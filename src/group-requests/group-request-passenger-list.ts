import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { fromBuffer, type ZipFile } from 'yauzl';

export const PASSENGER_LIST_MAX_BYTES = 2 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 12 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 128;
const MAX_PASSENGER_ROWS = 1_000;
const sections = [
  { start: 1, name: 'ARRIVALS' },
  { start: 8, name: 'DEPARTURES' },
];

export function readPassengerListTemplate() {
  return readFile(
    new URL('../../assets/group-requests/passenger-list.xlsx', import.meta.url),
  );
}

async function checkArchive(buffer: Buffer): Promise<void> {
  const zip = await new Promise<ZipFile>((resolve, reject) => {
    fromBuffer(buffer, { lazyEntries: true }, (error, file) => {
      if (error) reject(error);
      else resolve(file);
    });
  });

  try {
    if (zip.entryCount > MAX_ZIP_ENTRIES)
      throw new Error('Too many ZIP entries');
    const names = new Set<string>();
    let total = 0;
    let inflated = 0;
    for await (const entry of zip.eachEntry()) {
      total += entry.uncompressedSize;
      if (total > MAX_UNCOMPRESSED_BYTES || names.has(entry.fileName)) {
        throw new Error('Invalid ZIP contents');
      }
      names.add(entry.fileName);
      if (entry.fileName.endsWith('/')) continue;

      const stream = await zip.openReadStreamPromise(entry);
      // yauzl verifies the actual inflated size against the ZIP entry size.
      for await (const chunk of stream) {
        inflated += (chunk as Buffer).length;
        if (inflated > MAX_UNCOMPRESSED_BYTES) {
          throw new Error('ZIP entry too large');
        }
      }
    }
    if (!names.has('xl/workbook.xml') || !names.has('[Content_Types].xml')) {
      throw new Error('Missing XLSX workbook');
    }
  } finally {
    zip.close();
  }
}

export async function preparePassengerList(file?: Express.Multer.File) {
  if (!file?.buffer.length || !/\.xlsx$/i.test(file.originalname)) {
    throw new BadRequestException('Provide a passenger list in .xlsx format');
  }
  if (file.buffer.length > PASSENGER_LIST_MAX_BYTES) {
    throw new BadRequestException('The passenger list exceeds 2 MB');
  }

  const uploaded = new ExcelJS.Workbook();
  try {
    await checkArchive(file.buffer);
    await uploaded.xlsx.load(Uint8Array.from(file.buffer).buffer);
  } catch {
    throw new BadRequestException('Invalid or oversized XLSX workbook');
  }

  if (uploaded.worksheets.length !== 1) {
    throw new BadRequestException(
      'Use the passenger list template with one sheet',
    );
  }
  const input = uploaded.worksheets[0];
  if (input.rowCount > MAX_PASSENGER_ROWS + 3 || input.columnCount > 13) {
    throw new BadRequestException(
      'The passenger list exceeds the template limits',
    );
  }

  const clean = new ExcelJS.Workbook();
  const template = await readPassengerListTemplate();
  await clean.xlsx.load(Uint8Array.from(template).buffer);
  const output = clean.worksheets[0];
  for (const section of sections) {
    for (let column = section.start; column < section.start + 6; column++) {
      const expected = output.getCell(3, column);
      if (input.getCell(3, column).text.trim() !== expected.text.trim()) {
        throw new BadRequestException(
          `Invalid template header at ${expected.address}`,
        );
      }
    }
  }

  const errors: string[] = [];
  let passengerRows = 0;
  for (let row = 4; row <= input.rowCount; row++) {
    for (const section of sections) {
      const cells = Array.from({ length: 6 }, (_, index) =>
        input.getCell(row, section.start + index),
      );
      if (cells.every((cell) => cell.text.trim() === '')) continue;
      passengerRows++;
      if (!cells[0].text.trim()) {
        errors.push(
          `${section.name}, row ${row}, ${cells[0].address}: passenger name is required`,
        );
      }
      for (const cell of cells) {
        const value = cell.value;
        if (value === null) continue;
        if (
          typeof value === 'string' ||
          typeof value === 'number' ||
          value instanceof Date
        ) {
          output.getCell(cell.address).value = value;
        } else if (cell.type === ExcelJS.ValueType.RichText) {
          output.getCell(cell.address).value = cell.text;
        } else {
          errors.push(
            `${section.name}, row ${row}, ${cell.address}: use plain values`,
          );
        }
      }
      if (errors.length >= 20) {
        throw new BadRequestException({
          message: 'Passenger list validation failed',
          errors,
        });
      }
    }
  }

  if (errors.length) {
    throw new BadRequestException({
      message: 'Passenger list validation failed',
      errors,
    });
  }
  if (passengerRows === 0) {
    throw new BadRequestException('Add at least one passenger to the template');
  }

  // Store only values copied into the trusted template.
  return Buffer.from(await clean.xlsx.writeBuffer());
}
