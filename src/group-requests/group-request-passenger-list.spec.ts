import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import {
  preparePassengerList,
  readPassengerListTemplate,
} from './group-request-passenger-list.js';

async function filledTemplate(edit: (sheet: ExcelJS.Worksheet) => void) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    Uint8Array.from(await readPassengerListTemplate()).buffer,
  );
  const sheet = workbook.worksheets[0];
  sheet.getCell('A4').value = 'Sample Passenger';
  edit(sheet);
  return {
    originalname: 'passenger-list.xlsx',
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
  } as Express.Multer.File;
}

describe('preparePassengerList', () => {
  it('stores passenger values in a workbook built from the trusted template', async () => {
    const file = await filledTemplate((sheet) => {
      sheet.getCell('H4').value = 'Sample Departure';
      sheet.getCell('G4').value = 'Outside the passenger columns';
    });

    const result = new ExcelJS.Workbook();
    await result.xlsx.load(
      Uint8Array.from(await preparePassengerList(file)).buffer,
    );
    const sheet = result.worksheets[0];
    expect(sheet.getCell('A4').value).toBe('Sample Passenger');
    expect(sheet.getCell('H4').value).toBe('Sample Departure');
    expect(sheet.getCell('G4').value).toBeNull();
  });

  it('rejects formulas in passenger cells and reports the cell location', async () => {
    const file = await filledTemplate((sheet) => {
      sheet.getCell('D4').value = { formula: '1+1', result: 2 };
    });

    await expect(preparePassengerList(file)).rejects.toMatchObject({
      response: { errors: ['ARRIVALS, row 4, D4: use plain values'] },
    });
  });

  it('rejects a file renamed to .xlsx', async () => {
    const file = {
      originalname: 'passenger-list.xlsx',
      buffer: Buffer.from('not a workbook'),
    } as Express.Multer.File;

    await expect(preparePassengerList(file)).rejects.toThrow(
      'Invalid or oversized XLSX workbook',
    );
  });
});
