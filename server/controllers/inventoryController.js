const mongoose = require("mongoose");
const { Bill, MedicineInventory } = require("../models");
const {
  billSchema,
  medicineSchema,
  medicineUpdateSchema,
  paginationSchema
} = require("../validators");
const { isObjectId } = require("./patientController");
const { todayDate } = require("./appointmentController");

function addDays(dateValue, numberOfDays) {
  const date = new Date(dateValue + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + numberOfDays);
  return date.toISOString().slice(0, 10);
}

function medicineResponse(medicine) {
  const today = todayDate();
  const expired = medicine.expiry < today;
  const expiringSoon = !expired && medicine.expiry <= addDays(today, 30);
  let status = "In stock";

  if (expired) {
    status = "Expired";
  } else if (medicine.stock < medicine.lowStockThreshold) {
    status = "Low stock";
  } else if (expiringSoon) {
    status = "Expiring soon";
  }

  return {
    id: String(medicine._id),
    name: medicine.name,
    batch: medicine.batch,
    expiry: medicine.expiry,
    stock: medicine.stock,
    price: medicine.price,
    lowStockThreshold: medicine.lowStockThreshold,
    version: medicine.__v || 0,
    status
  };
}

async function getMedicines(req, res, next) {
  try {
    const result = paginationSchema.safeParse(req.query);
    if (!result.success) {
      return res.status(400).json({ error: "Invalid inventory query parameters." });
    }

    const filter = {};
    if (result.data.q) {
      const safeSearch = result.data.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.name = new RegExp(safeSearch, "i");
    }
    const page = result.data.page;
    const limit = result.data.limit;
    const medicines = await MedicineInventory.find(filter)
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit);
    const total = await MedicineInventory.countDocuments(filter);

    return res.json({
      medicines: medicines.map(medicineResponse),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    return next(error);
  }
}

async function createMedicine(req, res, next) {
  try {
    const result = medicineSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Enter valid medicine and batch details." });
    }
    const medicine = await MedicineInventory.create(result.data);
    return res.status(201).json({ medicine: medicineResponse(medicine) });
  } catch (error) {
    return next(error);
  }
}

async function updateMedicine(req, res, next) {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid medicine ID." });
    }

    const result = medicineUpdateSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error: "Enter a valid stock, price, or low-stock threshold." });
    }
    const { expectedVersion, ...changes } = result.data;
    const medicine = await MedicineInventory.findOneAndUpdate(
      { _id: req.params.id, ...(expectedVersion === undefined ? {} : { __v: expectedVersion }) },
      { $set: changes, $inc: { __v: 1 } },
      { returnDocument: "after", runValidators: true }
    );
    if (!medicine) {
      if (expectedVersion !== undefined && await MedicineInventory.exists({ _id: req.params.id })) {
        return res.status(409).json({ error: "This batch changed. Refresh inventory before updating stock." });
      }
      return res.status(404).json({ error: "Medicine not found." });
    }

    return res.json({ medicine: medicineResponse(medicine) });
  } catch (error) {
    return next(error);
  }
}

async function getBills(req, res, next) {
  try {
    const result = paginationSchema.safeParse(req.query);
    if (!result.success) {
      return res.status(400).json({ error: "Invalid billing query parameters." });
    }

    const page = result.data.page;
    const limit = result.data.limit;
    const bills = await Bill.find()
      .sort({ created_at: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit);
    const total = await Bill.countDocuments();

    const billList = bills.map(function mapBill(bill) {
      return {
        id: String(bill._id),
        medicine_name: bill.medicine_name,
        quantity: bill.quantity,
        unit_price: bill.unit_price,
        total: bill.total,
        created_at: bill.created_at,
        created_by: String(bill.created_by)
      };
    });
    return res.json({ bills: billList, pagination: { page, limit, total } });
  } catch (error) {
    return next(error);
  }
}

async function createBill(req, res, next) {
  let session;
  let requestKey;
  let details;
  const respond = (bill) => res.status(201).json({ bill: {
    id: String(bill._id), medicine_name: bill.medicine_name, quantity: bill.quantity,
    unit_price: bill.unit_price, total: bill.total, created_at: bill.created_at
  } });
  function checkReplay(bill) {
    if (String(bill.medicine) !== details.medicineId.toLowerCase() || bill.quantity !== details.quantity) {
      const error = new Error("This billing key was already used for a different sale."); error.status = 409; throw error;
    }
    return bill;
  }
  try {
    const result = billSchema.safeParse(req.body);
    if (!result.success || !isObjectId(result.data?.medicineId)) {
      return res.status(400).json({ error: "Select a valid medicine and quantity." });
    }
    details = result.data;
    requestKey = req.get("Idempotency-Key");
    if (requestKey !== undefined && !/^[A-Za-z0-9_-]{8,128}$/.test(requestKey)) {
      return res.status(400).json({ error: "Use an 8-128 character billing idempotency key." });
    }
    if (requestKey) {
      const previous = await Bill.findOne({ created_by: req.user._id, requestKey });
      if (previous) return respond(checkReplay(previous));
    }

    const medicineId = result.data.medicineId;
    const quantity = result.data.quantity;
    session = await mongoose.startSession();
    let bill;
    await session.withTransaction(async function updateStockAndCreateBill() {
      if (requestKey) {
        const previous = await Bill.findOne({ created_by: req.user._id, requestKey }).session(session);
        if (previous) { bill = checkReplay(previous); return; }
      }
      const medicine = await MedicineInventory.findById(medicineId).session(session);
      if (!medicine) { const error = new Error("Medicine not found."); error.status = 404; throw error; }
      if (medicine.expiry < todayDate()) { const error = new Error("This batch is expired and cannot be billed."); error.status = 400; throw error; }
      if (medicine.stock < quantity) { const error = new Error("Insufficient stock for this quantity."); error.status = 400; throw error; }
      const updatedMedicine = await MedicineInventory.findOneAndUpdate(
        {
          _id: medicineId,
          expiry: { $gte: todayDate() },
          stock: { $gte: quantity }
        },
        { $inc: { stock: -quantity, __v: 1 } },
        { returnDocument: "after", session: session }
      );
      if (!updatedMedicine) {
        const error = new Error("Stock changed while billing. Refresh the inventory and try again.");
        error.status = 409;
        throw error;
      }
      const unitPaise = Math.round(updatedMedicine.price * 100);
      const totalPaise = quantity * unitPaise;
      if (!Number.isSafeInteger(totalPaise) || Math.abs(updatedMedicine.price * 100 - unitPaise) >= 0.000001) {
        const error = new Error("This sale exceeds the supported billing amount."); error.status = 400; throw error;
      }

      const createdBills = await Bill.create(
        [{
          medicine: updatedMedicine._id,
          medicine_name: updatedMedicine.name,
          quantity: quantity,
          unit_price: updatedMedicine.price,
          total: totalPaise / 100,
          created_by: req.user._id,
          ...(requestKey ? { requestKey } : {})
        }],
        { session: session }
      );
      bill = createdBills[0];
    });

    return respond(bill);
  } catch (error) {
    if (error.code === 11000 && requestKey) {
      try {
        const previous = await Bill.findOne({ created_by: req.user._id, requestKey });
        if (previous) return respond(checkReplay(previous));
      } catch (replayError) { return next(replayError); }
    }
    return next(error);
  } finally {
    if (session) {
      await session.endSession();
    }
  }
}

module.exports = {
  getMedicines,
  createMedicine,
  updateMedicine,
  getBills,
  createBill,
  medicineResponse,
  addDays
};
