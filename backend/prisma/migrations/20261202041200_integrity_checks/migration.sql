-- Database-level integrity guards (defence in depth; services also validate).
-- CHECK constraints are enforced by MySQL 8.0.16+ and MariaDB 10.2+.

ALTER TABLE `stock_items`
  ADD CONSTRAINT `chk_stock_items_quantity_nonneg` CHECK (`quantity` >= 0),
  ADD CONSTRAINT `chk_stock_items_min_nonneg` CHECK (`minimumQuantity` >= 0),
  ADD CONSTRAINT `chk_stock_items_cost_nonneg` CHECK (`unitCost` >= 0);

ALTER TABLE `stock_transactions`
  ADD CONSTRAINT `chk_stock_tx_quantity_pos` CHECK (`quantity` > 0),
  ADD CONSTRAINT `chk_stock_tx_balance_nonneg` CHECK (`balanceBefore` >= 0 AND `balanceAfter` >= 0);

ALTER TABLE `assets`
  ADD CONSTRAINT `chk_assets_price_nonneg` CHECK (`acquisitionPrice` >= 0);

ALTER TABLE `request_items`
  ADD CONSTRAINT `chk_request_items_qty` CHECK (
    `quantityRequested` > 0
    AND (`quantityApproved` IS NULL OR `quantityApproved` >= 0)
    AND `quantityFulfilled` >= 0
    AND (`quantityApproved` IS NULL OR `quantityFulfilled` <= `quantityApproved`)
  );

ALTER TABLE `request_fulfillments`
  ADD CONSTRAINT `chk_request_fulfillments_qty` CHECK (`quantity` > 0);

ALTER TABLE `asset_assignments`
  ADD CONSTRAINT `chk_assignment_active_asset` CHECK (`activeAssetId` IS NULL OR `activeAssetId` = `assetId`);
