-- CreateTable
CREATE TABLE `vehicle_types` (
    `id` INTEGER UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(100) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `vehicles`
    ADD COLUMN `vehicle_type_id` INTEGER UNSIGNED NULL,
    ADD INDEX `vehicles_vehicle_type_id_idx` (`vehicle_type_id`),
    ADD CONSTRAINT `vehicles_vehicle_type_id_fkey` FOREIGN KEY (`vehicle_type_id`)
        REFERENCES `vehicle_types` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;
