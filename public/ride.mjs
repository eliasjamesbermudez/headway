// Rules for the pinned train saved on the phone. Runs in the browser and in tests.
// Spec: test/my-ride.test.mjs

import { arrivalStatus, timeValue } from "./format.mjs";

const HOUR = 60 * 60 * 1000;
const KEEP_AFTER_PINNING = 12 * HOUR; // a ride never lasts this long
const KEEP_AFTER_ARRIVING = HOUR; // long enough to see "Arrived"

// Whether to keep a saved pin. Time-based, not calendar-based, so a ride that
// crosses midnight isn't cleared halfway. `pin` is
// { legs: [{ trainId, from, to }], pinnedAt, arrivedAt? } with phone-clock times.
// Legs is a list so a Secaucus transfer can be added later.
export function keepPin(pin, now) {
  if (!validPin(pin)) return false;
  if (now - pin.pinnedAt > KEEP_AFTER_PINNING) return false;
  if (Number.isFinite(pin.arrivedAt) && now - pin.arrivedAt > KEEP_AFTER_ARRIVING) return false;
  return true;
}

function validPin(pin) {
  return (
    Array.isArray(pin?.legs) &&
    pin.legs.length > 0 &&
    pin.legs.every((leg) => [leg?.trainId, leg?.from, leg?.to].every((v) => typeof v === "string" && v)) &&
    Number.isFinite(pin.pinnedAt)
  );
}

// The top line of My ride: "Arrives Hoboken 10:32 PM", with the scheduled time
// struck through and "X min late" when NJ Transit's estimate is 2+ minutes past
// it (the same rule as My trains). After arrival: "Arrived Hoboken 10:33 PM",
// labeled "Our estimate" when the arrival is our inference, not NJ Transit's record.
export function arrivalText({ name, estimated, scheduledDeparture, arrived, inferred }) {
  const status = arrivalStatus({ estimated, scheduledDeparture });
  if (arrived) {
    return { lead: `Arrived ${name}`, time: status.time, was: null, label: inferred ? "Our estimate" : "" };
  }
  const late = status.was
    ? Math.floor(timeValue(estimated) / 60000) - Math.floor(timeValue(scheduledDeparture) / 60000)
    : 0;
  return {
    lead: `Arrives ${name}`,
    time: status.time,
    was: status.was,
    label: status.time ? (late ? `${late} min late` : "On time") : "",
  };
}
