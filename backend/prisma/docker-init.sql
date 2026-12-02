-- Runs once when the Docker MySQL volume is first created.
-- The test database is separate so automated tests never touch development data.
CREATE DATABASE IF NOT EXISTS dbptc_inventory_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON dbptc_inventory_test.* TO 'dbptc'@'%';
-- Prisma Migrate (development only) needs to create a temporary shadow database.
GRANT CREATE, DROP ON *.* TO 'dbptc'@'%';
FLUSH PRIVILEGES;
