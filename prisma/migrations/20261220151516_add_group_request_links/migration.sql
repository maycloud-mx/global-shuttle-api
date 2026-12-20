-- AlterTable
ALTER TABLE `group_requests` ADD COLUMN `information_completed_at` DATETIME(3) NULL,
    ADD COLUMN `information_completed_by` INTEGER UNSIGNED NULL;

-- CreateTable
CREATE TABLE `group_request_links` (
    `id` INTEGER UNSIGNED NOT NULL AUTO_INCREMENT,
    `group_request_id` INTEGER UNSIGNED NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `revoked_by` INTEGER UNSIGNED NULL,
    `first_accessed_at` DATETIME(3) NULL,
    `last_accessed_at` DATETIME(3) NULL,
    `reactivation_count` INTEGER UNSIGNED NOT NULL DEFAULT 0,
    `last_reactivated_at` DATETIME(3) NULL,
    `last_reactivated_by` INTEGER UNSIGNED NULL,
    `created_by` INTEGER UNSIGNED NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `group_request_links_token_hash_key`(`token_hash`),
    INDEX `group_request_links_group_request_id_revoked_at_expires_at_idx`(`group_request_id`, `revoked_at`, `expires_at`),
    INDEX `group_request_links_expires_at_idx`(`expires_at`),
    INDEX `group_request_links_created_by_idx`(`created_by`),
    INDEX `group_request_links_revoked_by_idx`(`revoked_by`),
    INDEX `group_request_links_last_reactivated_by_idx`(`last_reactivated_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `group_requests_information_completed_by_idx` ON `group_requests`(`information_completed_by`);

-- AddForeignKey
ALTER TABLE `group_requests` ADD CONSTRAINT `group_requests_information_completed_by_fkey` FOREIGN KEY (`information_completed_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `group_request_links` ADD CONSTRAINT `group_request_links_group_request_id_fkey` FOREIGN KEY (`group_request_id`) REFERENCES `group_requests`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `group_request_links` ADD CONSTRAINT `group_request_links_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `group_request_links` ADD CONSTRAINT `group_request_links_revoked_by_fkey` FOREIGN KEY (`revoked_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `group_request_links` ADD CONSTRAINT `group_request_links_last_reactivated_by_fkey` FOREIGN KEY (`last_reactivated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
