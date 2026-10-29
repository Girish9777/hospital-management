const express = require("express");
const {
  getMedicines,
  createMedicine,
  updateMedicine,
  getBills,
  createBill
} = require("../controllers/inventoryController");
const { protect, authorize } = require("../middleware/routeAuth");

const router = express.Router();

router.get("/medicines", protect, authorize("owner", "chemist", "doctor"), getMedicines);
router.post("/medicines", protect, authorize("owner", "chemist"), createMedicine);
router.put("/medicines/:id", protect, authorize("owner", "chemist"), updateMedicine);
router.get("/bills", protect, authorize("owner", "chemist"), getBills);
router.post("/bills", protect, authorize("owner", "chemist"), createBill);

module.exports = router;
