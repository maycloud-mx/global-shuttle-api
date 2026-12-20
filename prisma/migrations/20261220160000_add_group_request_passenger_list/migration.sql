ALTER TABLE `group_requests`
    ADD COLUMN `passenger_list_public_id` VARCHAR(191) NULL,
    ADD COLUMN `passenger_list_uploaded_at` DATETIME(3) NULL;
