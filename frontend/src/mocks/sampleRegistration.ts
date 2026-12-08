/**
 * Auto-fill for the customer registration form: a complete, valid importer registration.
 * Every call returns a fresh one — new person, new company, new address — so pressing
 * Auto-fill again never repeats the last.
 */
import { COUNTRIES, HEARD_FROM, IMPORTER_TYPES, type RegValues } from "@/domain/registration";

const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const int = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

// No demo-staff names here, so an auto-filled registrant never looks like a colleague.
const FIRST = ["Kiri", "Lucas", "Ruby", "Ari", "Sione", "Emma", "Rawiri", "Olivia", "Ethan", "Hana", "Noah", "Charlotte", "Tane", "Isla", "Jack", "Mei"];
const LAST = ["Bennett", "Ngata", "Sharma", "Smith", "Tupou", "Hughes", "Kaur", "Brown", "Henare", "Taylor", "Chen", "Clarke", "Parata", "Singh", "Reid", "Morgan"];
const PLACE = ["Harbour", "Summit", "Waitematā", "Kauri", "Pacific", "Riverside", "Coastal", "Northshore", "Ironsand", "Lakeside", "Totara", "Matariki", "Greenlane"];
const KIND = ["Motors", "Auto Traders", "Car Sales", "Vehicle Imports", "Auto Group", "Car Co", "Motor Company", "Autos"];
const TITLES = ["Purchasing Manager", "Director", "Operations Manager", "Owner", "Sales Manager", "Import Coordinator"];
const STREETS = ["Quay Street", "Great South Road", "Lambton Quay", "Victoria Street", "The Strand", "Wairau Road", "Colombo Street", "Anzac Avenue"];

/** New Zealand suburb, city and postcode that actually belong together. */
const NZ_PLACES = [
  { suburb: "Auckland CBD", city: "Auckland", postcode: "1010" },
  { suburb: "Penrose", city: "Auckland", postcode: "1061" },
  { suburb: "Takapuna", city: "Auckland", postcode: "0622" },
  { suburb: "Hamilton East", city: "Hamilton", postcode: "3216" },
  { suburb: "Mount Maunganui", city: "Tauranga", postcode: "3116" },
  { suburb: "Wellington Central", city: "Wellington", postcode: "6011" },
  { suburb: "Addington", city: "Christchurch", postcode: "8024" },
  { suburb: "South Dunedin", city: "Dunedin", postcode: "9012" },
];

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");

/**
 * A full set of registration values. The delivery and billing ticks are left on, so what comes
 * back is exactly what someone would have typed with both addresses taken from the company's.
 */
export function sampleRegistration(): RegValues {
  const first = pick(FIRST);
  const last = pick(LAST);
  const company = `${pick(PLACE)} ${pick(KIND)}`;
  const domain = `${slug(company).slice(0, 14)}.test`;
  const place = pick(NZ_PLACES);
  const trader = pick(IMPORTER_TYPES) === "Registered Motor Trader";

  return {
    firstName: first,
    lastName: last,
    jobTitle: pick(TITLES),
    // A fresh address every time, so Auto-fill never collides with an account already registered.
    email: `${slug(first)}.${slug(last)}${int(10, 99)}@${domain}`,
    mobile: `+64 21 ${int(100, 999)} ${int(1000, 9999)}`,
    phone: `0${int(3, 9)} ${int(100, 999)} ${int(1000, 9999)}`,
    fax: "",
    importerType: trader ? "Registered Motor Trader" : "Private importer",
    motorTraderRef: trader ? `MT-${int(10000, 99999)}` : "",
    company,
    physicalCountry: COUNTRIES[0],
    physicalStreet: `${int(1, 320)} ${pick(STREETS)}`,
    physicalSuburb: place.suburb,
    physicalCity: place.city,
    physicalPostcode: place.postcode,
    website: `https://www.${domain}`,
    co2Number: `CO2-${int(100000, 999999)}`,
    deliveryCompany: "",
    deliverySameAsPhysical: "yes",
    billingSameAsPhysical: "yes",
    heardFrom: pick(HEARD_FROM),
  };
}
