import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useResource } from "../hooks/useResource";
import { clinicTimeZone } from "../lib/date";
import {
  Badge,
  money,
  PageHeader,
  Panel,
  ResourceState,
  Table,
} from "../components/ui";

export default function Dashboard() {
  const { user } = useAuth();
  const resource = useResource("/dashboard/stats");
  const data = resource.data;
  const clinical = user.role !== "chemist";
  const pharmacy = ["owner", "chemist"].includes(user.role);
  const metrics = data
    ? [
        [user.role === "doctor" ? "Assigned patients" : user.role === "chemist" ? "Medicine batches" : "Registered patients",
          user.role === "chemist" ? data.medicines : data.patients,
          user.role === "doctor" ? "Active assigned records" : user.role === "chemist" ? "Inventory batches" : "Active clinic records"],
        ["Today's appointments", data.todayAppointments, "Booked for today"],
        ["Active doctors", data.doctors, "Care team members"],
        [
          pharmacy ? "Pharmacy revenue" : "Total appointments",
          pharmacy ? money(data.revenue) : data.appointments,
          pharmacy ? "Recorded medicine sales" : "Across your workspace",
        ],
      ]
    : [];
  return (
    <>
      <PageHeader
        title={`Welcome, ${user.displayName}`}
        description="A clear view of your clinic, so you can focus on care."
      >
        <span className="date-pill">
          {new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: clinicTimeZone() }).format(
            new Date(),
          )}
        </span>
      </PageHeader>
      <div className="overview-banner">
        <div>
          <p className="eyebrow">CARE STARTS WITH CONNECTION</p>
          <h2>Your clinic. Working together.</h2>
          <p>
            Keep every visit organized, from the first appointment to follow-up
            care.
          </p>
        </div>
        <span className="banner-symbol" aria-hidden="true">
          ✚
        </span>
      </div>
      <ResourceState resource={resource} />
      {data && (
        <>
          <div className="metrics">
            {metrics.map(([label, value, note], i) => (
              <article className="metric" key={label}>
                <span className="metric-icon" aria-hidden="true">
                  {["♧", "▦", "✚", "↗"][i]}
                </span>
                <p>{label}</p>
                <strong>{value}</strong>
                <small>{note}</small>
              </article>
            ))}
          </div>
          <div className="quick-links">
            {clinical && (
              <>
                <Link to="/patients">
                  Patient records <span>↗</span>
                </Link>
                <Link to="/appointments">
                  Manage appointments <span>↗</span>
                </Link>
              </>
            )}
            {["owner", "doctor"].includes(user.role) && (
              <Link to="/analysis">
                AI symptom summary <span>↗</span>
              </Link>
            )}
            {pharmacy && (
              <Link to="/pharmacy">
                Pharmacy & billing <span>↗</span>
              </Link>
            )}
          </div>
          {clinical && (
            <div className="dashboard-grid">
              <Panel
                title="Upcoming appointments"
                description="Your next booked clinic visits"
              >
                <Table
                  rows={data.upcoming}
                  empty="No upcoming appointments. New bookings will appear here."
                  columns={[
                    ["Patient", (row) => row.patient_name],
                    ["Doctor", (row) => row.doctor_name],
                    [
                      "Visit",
                      (row) => (
                        <>
                          {row.date}
                          <small className="cell-detail">{row.time}</small>
                        </>
                      ),
                    ],
                    ["Status", (row) => <Badge>{row.status}</Badge>],
                  ]}
                />
              </Panel>
              <Panel
                title="Recently registered"
                description="The latest additions to your patient directory"
              >
                <Table
                  rows={data.recentPatients}
                  empty="No patients registered yet."
                  columns={[
                    ["Patient", (row) => row.name],
                    ["Age", (row) => row.age],
                    ["Contact", (row) => row.phone],
                  ]}
                />
              </Panel>
            </div>
          )}
          {pharmacy && (
            <Panel title="Pharmacy overview">
              <div className="stock-summary">
                <p>
                  <strong>{data.medicines}</strong> medicine batches
                </p>
                <p>
                  <strong>{data.lowStock}</strong> below stock threshold
                </p>
                <p>
                  <strong>{data.expired}</strong> expired batches
                </p>
                <p>
                  <strong>{data.appointments}</strong> total appointments
                </p>
              </div>
            </Panel>
          )}
        </>
      )}
    </>
  );
}
