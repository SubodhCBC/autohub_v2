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

/** Make, model and the chassis prefix that model uses. */
const VEHICLES = [
  { make: "Toyota", model: "Prius", chassis: "ZVW30" },
  { make: "Toyota", model: "Aqua", chassis: "NHP10" },
  { make: "Toyota", model: "Corolla Fielder", chassis: "NZE161G" },
  { make: "Toyota", model: "Harrier", chassis: "ZSU60W" },
  { make: "Mazda", model: "Demio", chassis: "DJ5FS" },
  { make: "Mazda", model: "CX-5", chassis: "KF2P" },
  { make: "Nissan", model: "Leaf", chassis: "ZE1" },
  { make: "Nissan", model: "Note", chassis: "E12" },
  { make: "Honda", model: "Fit", chassis: "GK3" },
  { make: "Honda", model: "Vezel", chassis: "RU3" },
  { make: "Subaru", model: "Forester", chassis: "SJ5" },
  { make: "Subaru", model: "Impreza", chassis: "GP7" },
  { make: "Suzuki", model: "Swift", chassis: "ZC83S" },
  { make: "Mitsubishi", model: "Outlander", chassis: "GF8W" },
] as const;

const COLOURS = ["White", "Silver", "Black", "Pearl White", "Grey", "Blue", "Red", "Dark Green", "Champagne"];
const FIRST = ["Aroha", "James", "Mere", "Liam", "Sione", "Emma", "Rawiri", "Olivia", "Ethan", "Hana", "Noah", "Charlotte", "Tane", "Isla", "Jack", "Mei"];
const LAST = ["Walker", "Ngata", "Patel", "Smith", "Tupou", "Wilson", "Kaur", "Brown", "Henare", "Taylor", "Chen", "Clarke", "Parata", "Singh", "Reid", "Morgan"];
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
const TRANSPORTERS = ["Pacific Car Carriers", "Northline Transport", "KiwiHaul Logistics"];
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

  return {
    source_ref: `BX-${int(100000, 999999)}`,
    notes: pick(NOTES),
    stock_check: "no",
    customer_name: name,
    customer_type: dealer ? "dealer" : "private",
    contact,
    email,
    phone: dealer ? `${r.phone} 555 ${digits(4)}` : `02${int(1, 2)} 555 ${digits(4)}`,
    region: r.region,
    vin: `${v.chassis}-${digits(7)}`,
    make: v.make,
    model: v.model,
    year: String(int(thisYear - 10, thisYear - 1)),
    colour: pick(COLOURS),
    value_nzd: String(int(80, 450) * 100),
    odometer_km: String(int(8, 140) * 1000 + int(0, 999)),
    vessel,
    voyage_no: `${voyageCode}${int(2600, 2699)}`,
    origin_port: pick(ORIGINS),
    destination_port: pick(NZ_PORTS),
    eta,
    transporter: pick(TRANSPORTERS),
    delivery_address: `${int(1, 250)} ${pick(r.streets)}, ${r.region}`,
    export_certificate_ref: `EC-${int(10000, 99999)}`,
    biosecurity_ref: `BIO-${int(10000, 99999)}`,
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
    if (last && (next.customer_name === last.customer_name || next.contact === last.contact || `${next.make} ${next.model}` === `${last.make} ${last.model}`)) continue;
    last = next;
    return next;
  }
  // Practically unreachable; still return something valid.
  return (last = build(db, vessels));
}
