-- CreateTable
CREATE TABLE `group_requests` (
    `id` INTEGER UNSIGNED NOT NULL AUTO_INCREMENT,
    `full_name` VARCHAR(150) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(30) NOT NULL,
    `country_id` INTEGER UNSIGNED NOT NULL,
    `activity_type_id` INTEGER UNSIGNED NOT NULL,
    `estimated_passengers` INTEGER UNSIGNED NOT NULL,
    `arrival_date` DATE NOT NULL,
    `departure_date` DATE NULL,
    `comments` TEXT NULL,
    `status` ENUM('PENDING', 'CONTACTED', 'AWAITING_INFORMATION', 'INFORMATION_RECEIVED', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `source` ENUM('WEB', 'ADMIN') NOT NULL,
    `created_by` INTEGER UNSIGNED NULL,
    `updated_by` INTEGER UNSIGNED NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `group_requests_country_id_idx`(`country_id`),
    INDEX `group_requests_activity_type_id_idx`(`activity_type_id`),
    INDEX `group_requests_status_created_at_idx`(`status`, `created_at`),
    INDEX `group_requests_source_idx`(`source`),
    INDEX `group_requests_email_idx`(`email`),
    INDEX `group_requests_arrival_date_idx`(`arrival_date`),
    INDEX `group_requests_created_by_idx`(`created_by`),
    INDEX `group_requests_updated_by_idx`(`updated_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `group_requests` ADD CONSTRAINT `group_requests_country_id_fkey` FOREIGN KEY (`country_id`) REFERENCES `countries`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `group_requests` ADD CONSTRAINT `group_requests_activity_type_id_fkey` FOREIGN KEY (`activity_type_id`) REFERENCES `activity_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `group_requests` ADD CONSTRAINT `group_requests_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `group_requests` ADD CONSTRAINT `group_requests_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
