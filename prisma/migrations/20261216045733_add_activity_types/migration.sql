-- CreateTable
CREATE TABLE `activity_types` (
    `id` INTEGER UNSIGNED NOT NULL AUTO_INCREMENT,
    `name_es` VARCHAR(150) NOT NULL,
    `name_en` VARCHAR(150) NOT NULL,
    `code` VARCHAR(50) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `status` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NULL,

    UNIQUE INDEX `activity_types_code_key`(`code`),
    INDEX `activity_types_status_sort_order_idx`(`status`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
