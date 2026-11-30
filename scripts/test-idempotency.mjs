import { randomUUID } from 'node:crypto';

// ==================================================
// CONFIGURATION
// ==================================================

const BASE_URL = 'http://127.0.0.1:3000';

const URL = `${BASE_URL}/api/v1/public/reservations`;

const REQUEST_COUNT = 5;

const idempotencyKey = randomUUID();

// ==================================================
// REQUEST BODY
// ==================================================

const body = {
  serviceTypeId: 1,
  rateId: 65,
  originTransferPointId: 4512,
  destinationTransferPointId: 3105,
  passengers: 2,
  luggage: 3,
  expectedTotal: '53.00',

  customer: {
    firstName: 'Test',
    lastName: 'Concurrent Idempotency',
    email: 'test@example.com',
    phone: '+529981234567',
    countryId: 1,
  },

  outbound: {
    serviceDate: '2026-12-15',
    serviceTime: '14:30',
    flightNumber: 'AA123',
    airlineId: 87,
  },
};

// ==================================================
// SEND REQUEST
// ==================================================

async function sendRequest(index) {
  const startedAt = Date.now();

  try {
    const response = await fetch(URL, {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },

      body: JSON.stringify(body),
    });

    const result = await response.json();

    return {
      request: index,
      status: response.status,
      success: result.success,
      reservationId: result.data?.id,
      folio: result.data?.folio,
      expiresAt: result.data?.expiresAt,
      transferUuid:
        result.data?.transferGroups?.[0]?.uuid,
      durationMs: Date.now() - startedAt,
      message: result.message,
    };
 } catch (error) {
  return {
    request: index,
    success: false,
    message: error.message,
    errorCode: error.cause?.code,
    errorDetails: error.cause?.message,
  };
}
}

// ==================================================
// EXECUTE CONCURRENT REQUESTS
// ==================================================

console.log('Idempotency-Key:', idempotencyKey);
console.log('Sending concurrent requests...');

const results = await Promise.all(
  Array.from(
    { length: REQUEST_COUNT },
    (_, index) => sendRequest(index + 1),
  ),
);

// ==================================================
// RESULTS
// ==================================================

console.table(results);

const successfulResults = results.filter(
  (result) =>
    result.success &&
    result.status === 201 &&
    Number.isInteger(result.reservationId),
);

const uniqueReservationIds = new Set(
  successfulResults.map(
    (result) => result.reservationId,
  ),
);

const uniqueFolios = new Set(
  successfulResults.map(
    (result) => result.folio,
  ),
);

const uniqueExpirations = new Set(
  successfulResults.map(
    (result) => result.expiresAt,
  ),
);

const uniqueTransferUuids = new Set(
  successfulResults.map(
    (result) => result.transferUuid,
  ),
);

const passed =
  successfulResults.length === REQUEST_COUNT &&
  uniqueReservationIds.size === 1 &&
  uniqueFolios.size === 1 &&
  uniqueExpirations.size === 1 &&
  uniqueTransferUuids.size === 1;

console.log('\n========== SUMMARY ==========');

console.log('Total requests:', REQUEST_COUNT);
console.log('Successful:', successfulResults.length);
console.log('Unique reservations:', uniqueReservationIds.size);
console.log('Unique folios:', uniqueFolios.size);
console.log('Unique expirations:', uniqueExpirations.size);
console.log('Unique transfer UUIDs:', uniqueTransferUuids.size);
console.log('Test passed:', passed);

process.exitCode = passed ? 0 : 1;