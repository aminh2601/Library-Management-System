CREATE TABLE IF NOT EXISTS auth_limits (
  bucket BINARY(32) PRIMARY KEY,
  window_start BIGINT UNSIGNED NOT NULL,
  hits INT UNSIGNED NOT NULL,
  INDEX idx_limit_window (window_start)
) ENGINE=InnoDB;
