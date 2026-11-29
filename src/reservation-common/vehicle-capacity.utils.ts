// ==================================================
// VEHICLE CAPACITY CONFIGURATION
// ==================================================

export const MAX_UNITS_PER_OPTION = 4;

// ==================================================
// TYPES
// ==================================================

export interface VehicleCapacityOption {
  unitsRequired: number;
  totalCapacity: number;
  passengerDistribution: number[];
}

// ==================================================
// CALCULATE VEHICLE CAPACITY
// ==================================================

export function calculateVehicleCapacity(
  passengers: number,
  minPax: number,
  maxPax: number,
): VehicleCapacityOption | null {
  // ==================================================
  // VALIDATE CAPACITY CONFIGURATION
  // ==================================================

  if (
    !Number.isInteger(passengers) ||
    passengers < 1 ||
    !Number.isInteger(minPax) ||
    !Number.isInteger(maxPax) ||
    minPax < 1 ||
    maxPax < 1 ||
    minPax > maxPax
  ) {
    return null;
  }

  // ==================================================
  // CALCULATE REQUIRED UNITS
  // ==================================================

  const unitsRequired = Math.ceil(passengers / maxPax);

  if (unitsRequired > MAX_UNITS_PER_OPTION) {
    return null;
  }

  // ==================================================
  // VALIDATE TOTAL CAPACITY
  // ==================================================

  const totalMinCapacity = unitsRequired * minPax;
  const totalCapacity = unitsRequired * maxPax;

  if (passengers < totalMinCapacity || passengers > totalCapacity) {
    return null;
  }

  // ==================================================
  // DISTRIBUTE PASSENGERS
  // ==================================================

  const passengerDistribution = distributeQuantity(passengers, unitsRequired);

  return {
    unitsRequired,
    totalCapacity,
    passengerDistribution,
  };
}

// ==================================================
// DISTRIBUTE QUANTITY BETWEEN UNITS
// ==================================================

export function distributeQuantity(quantity: number, units: number): number[] {
  if (
    !Number.isInteger(quantity) ||
    quantity < 0 ||
    !Number.isInteger(units) ||
    units < 1
  ) {
    throw new RangeError('Invalid quantity or number of units');
  }

  const baseQuantity = Math.floor(quantity / units);
  const remainingQuantity = quantity % units;

  return Array.from(
    { length: units },
    (_, index) => baseQuantity + (index < remainingQuantity ? 1 : 0),
  );
}
