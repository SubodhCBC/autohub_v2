/**
 * Auto-fill for the Create order form: a complete, valid set of order details.
 * Every call returns a fresh set — new customer, new chassis, new vehicle and
 * freight — so pressing Auto-fill again never repeats the previous one.
 */
import type { Database } from "@/types/domain";
import { findDuplicate } from "@/domain/orders";
import { matchCustomer } from "@/domain/imports";

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const int = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
const digits = (n: number) => Array.from({ length: n }, () => int(0, 9)).join("");

const VIN_CHARS = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
const vinChars = (n: number) => Array.from({ length: n }, () => VIN_CHARS[Math.floor(Math.random() * VIN_CHARS.length)]).join("");

/** Make, model, WMI prefix, model code and powertrain. */
const VEHICLES = [
  { make: "Toyota", model: "Prius", wmi: "JTD", chassis: "ZVW30", fuel: "HYBRID" },
  { make: "Toyota", model: "Aqua", wmi: "JTD", chassis: "NHP10", fuel: "HYBRID" },
  { make: "Toyota", model: "Corolla Fielder", wmi: "JT2", chassis: "NZE161G", fuel: "GASOLINE" },
  { make: "Toyota", model: "Harrier", wmi: "JTJ", chassis: "ZSU60W", fuel: "GASOLINE" },
  { make: "Mazda", model: "Demio", wmi: "JM1", chassis: "DJ5FS", fuel: "GASOLINE" },
  { make: "Mazda", model: "CX-5", wmi: "JM3", chassis: "KF2P", fuel: "GASOLINE" },
  { make: "Nissan", model: "Leaf", wmi: "JN1", chassis: "ZE1", fuel: "ELECTRIC" },
  { make: "Nissan", model: "Note", wmi: "JN1", chassis: "E12", fuel: "GASOLINE" },
  { make: "Honda", model: "Fit", wmi: "JHM", chassis: "GK3", fuel: "GASOLINE" },
  { make: "Honda", model: "Vezel", wmi: "JHM", chassis: "RU3", fuel: "GASOLINE" },
  { make: "Subaru", model: "Forester", wmi: "JF2", chassis: "SJ5", fuel: "GASOLINE" },
  { make: "Subaru", model: "Impreza", wmi: "JF1", chassis: "GP7", fuel: "GASOLINE" },
  { make: "Suzuki", model: "Swift", wmi: "JS2", chassis: "ZC83S", fuel: "GASOLINE" },
  { make: "Mitsubishi", model: "Outlander", wmi: "JA4", chassis: "GF8W", fuel: "GASOLINE" },
] as const;

/** Japanese model-code prefixes by powertrain (emissions class). */
const MODEL_CODE_PREFIX = { GASOLINE: ["DBA", "5BA"], HYBRID: ["DAA", "6AA"], ELECTRIC: ["ZAA"] } as const;

const COLOURS = ["White", "Silver", "Black", "Pearl White", "Grey", "Blue", "Red", "Dark Green", "Champagne"];
// No demo-staff names here, so an auto-filled private buyer never looks like a colleague.
const FIRST = ["Kiri", "Lucas", "Ruby", "Ari", "Sione", "Emma", "Rawiri", "Olivia", "Ethan", "Hana", "Noah", "Charlotte", "Tane", "Isla", "Jack", "Mei"];
const LAST = ["Bennett", "Ngata", "Sharma", "Smith", "Tupou", "Hughes", "Kaur", "Brown", "Henare", "Taylor", "Chen", "Clarke", "Parata", "Singh", "Reid", "Morgan"];
const PLACE = ["Harbour", "Summit", "Waitematā", "Kauri", "Pacific", "Riverside", "Coastal", "Northshore", "Ironsand", "Southern Alps", "Lakeside", "Totara", "Matariki", "Greenlane"];
const KIND = ["Motors", "Auto Traders", "Car Sales", "Vehicle Imports", "Auto Group", "Car Co", "Motor Company", "Autos"];
const REGIONS = [
  { region: "Auckland", phone: "09", streets: ["Quay Street", "Great South Road", "Dominion Road", "Ponsonby Road"] },
  { region: "Waikato", phone: "07", streets: ["Victoria Street", "Te Rapa Road", "Grey Street"] },
  { region: "Bay of Plenty", phone: "07", streets: ["Cameron Road", "Maunganui Road", "Fenton Street"] },
  { region: "Wellington", phone: "04", streets: ["Lambton Quay", "Willis Street", "Hutt Road"] },
  { region: "Canterbury", phone: "03", streets: ["Riccarton Road", "Colombo Street", "Moorhouse Avenue"] },
  { region: "Otago", phone: "03", streets: ["George Street", "Princes Street", "Andersons Bay Road"] },
  { region: "Hawke's Bay", phone: "06", streets: ["Kennedy Road", "Heretaunga Street", "Marine Parade"] },
] as const;
const ORIGINS = ["Nagoya", "Osaka", "Yokohama", "Kobe"];
const NZ_PORTS = ["Auckland", "Tauranga", "Wellington", "Lyttelton"];
const AGENTS = ["Kansai Export Co.", "Chubu Auto Export", "Kanto Vehicle Trading"];
const SHIPPING_LINES = ["Pacific Ro-Ro Lines", "Tasman Car Carriers", "Southern Cross Shipping"];
const VESSELS = ["MV Tasman Trader", "MV Aotea Horizon", "MV Southern Star", "MV Pacific Link"];
const NOTES = [
  "Dealer wants delivery before the end of the month",
  "Customer will collect from the port if transport is delayed",
  "Call the contact before delivery",
  "Second vehicle for this customer this quarter",
  "Keys and service book to go with the vehicle",
  "",
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

let last: Record<string, string> | null = null;

function build(db: Database, vessels: string[]): Record<string, string> {
  const v = pick(VEHICLES);
  const r = pick(REGIONS);
  const dealer = Math.random() < 0.75;
  const contact = `${pick(FIRST)} ${pick(LAST)}`;
  const name = dealer ? `${pick(PLACE)} ${pick(KIND)}` : contact;
  const domain = `${slug(name)}.test`;
  const email = dealer ? `${pick(["orders", "accounts", "imports", slug(contact.split(" ")[0])])}@${domain}` : `${slug(contact.split(" ")[0])}.${slug(contact.split(" ")[1])}@mail.test`;
  const eta = new Date(Date.now() + int(7, 45) * 86_400_000).toISOString().slice(0, 10);
  const vessel = pick(vessels.length ? vessels : VESSELS);
  const voyageCode = vessel.replace(/^MV\s+/, "").split(/\s+/).map((w) => w[0]).join("").toUpperCase().slice(0, 2).padEnd(2, "X");
  const thisYear = new Date().getFullYear();

  const ref = String(int(1040000, 1099999));
  const address = `${int(1, 250)} ${pick(r.streets)}, ${r.region}`;
  const phone = dealer ? `${r.phone} 555 ${digits(4)}` : `02${int(1, 2)} 555 ${digits(4)}`;
  const agent = pick(AGENTS);
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const etdOffset = int(-20, -3);
  const invoiceNo = String(int(30000000, 49999999));
  const bookingNo = `1800${digits(7)}`;

  return {
    source_ref: ref,
    ah_ref: ref,
    order_date: day(etdOffset - int(20, 60)),
    agent_name: agent,
    invoice_no: invoiceNo,
    booking_no: bookingNo,
    shipping_status: "SHIPPED",
    notes: pick(NOTES),
    stock_check: "no",
    customer_name: name,
    buyer_address: address,
    phone,
    email,
    consignee_name: "",
    consignee_address: "",
    consignee_phone: "",
    consignee_email: "",
    shipper_name: `${agent}, Ltd.`,
    vin: `${v.wmi}${vinChars(8)}${digits(6)}`,
    make: v.make,
    model: v.model,
    model_code: `${pick(MODEL_CODE_PREFIX[v.fuel])}-${v.chassis}`,
    model_variant: digits(4),
    grade: pick(["", "S", "G", "X", "Touring", "Hybrid G"]),
    year: String(int(thisYear - 10, thisYear - 1)),
    colour: pick(COLOURS),
    odometer_km: String(int(8, 140) * 1000 + int(0, 999)),
    engine_cc: v.fuel === "ELECTRIC" ? "" : String(pick([1300, 1500, 1800, 2000, 2500])),
    fuel: v.fuel,
    seats: "5",
    shape: pick(["S", "W", "H"]),
    weight_kg: String(int(1000, 1700)),
    gvm_kg: String(int(1300, 2100)),
    length_cm: String(int(395, 470)),
    width_cm: String(int(169, 185)),
    height_cm: String(int(145, 170)),
    m3: (int(1000, 1400) / 100).toFixed(2),
    currency: "¥",
    price: String(int(30, 250) * 10000),
    shipping_company: pick(SHIPPING_LINES),
    vessel,
    voyage_no: `${voyageCode}${int(2600, 2699)}`,
    origin_port: pick(ORIGINS),
    destination_port: pick(NZ_PORTS),
    destination: "NEW ZEALAND",
    etd: day(etdOffset),
    eta,
    freight_forwarder: pick(["Chubu Forwarding", "Kansai Logistics", "Kanto Freight"]),
    keep_place: pick(["Nagoya Yard 3", "Osaka Yard 1", "Yokohama Yard 2", "Kobe Yard 4"]),
    gate_in: day(etdOffset - int(5, 20)),
    bl_no: `PRRL${bookingNo}`,
    house_bl_no: invoiceNo,
    container_no: "",
    seal_no: "",
    inspection: pick(["Not inspected", "Inspected"]),
    meter_inspection: "Checked",
    maf: pick(["JEVIC", "QISJ"]),
    aei: `JP${int(1000, 1999)}UV`,
    asbestos_check: "Clear",
    asbestos_repair: "",
    vehicle_condition: pick(["", "Minor scratches, rear bumper", "Clean", "Small dent, driver door"]),
    nzta_damage: "None",
  };
}

/**
 * A new set of details, different from the previous one: the customer, chassis
 * and vehicle all change, the customer is new (not an existing record) and the
 * chassis isn't on any order yet.
 */
export function sampleOrder(db: Database, vessels: string[]): Record<string, string> {
  for (let i = 0; i < 50; i++) {
    const next = build(db, vessels);
    if (matchCustomer(db, next.customer_name) || findDuplicate(db, next.vin)) continue;
    if (last && (next.customer_name === last.customer_name || `${next.make} ${next.model}` === `${last.make} ${last.model}`)) continue;
    last = next;
    return next;
  }
  // Practically unreachable; still return something valid.
  return (last = build(db, vessels));
}
