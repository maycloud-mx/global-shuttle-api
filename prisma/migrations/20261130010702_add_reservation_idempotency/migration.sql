-- AlterTable
ALTER TABLE `reservations` ADD COLUMN `idempotency_key` VARCHAR(191) NULL,
    ADD COLUMN `request_hash` CHAR(64) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `reservations_idempotency_key_key` ON `reservations`(`idempotency_key`);
