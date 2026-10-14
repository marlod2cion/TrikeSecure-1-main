-- TrikeSecure fresh database import, updated 2026-10-13.
-- In phpMyAdmin, select an empty target database before importing this file.
-- Tables and triggers match server/schema.sql; existing tables are not replaced or deleted.
-- Preserves the two original commuter accounts and their password hashes.
-- Adds four demo accounts and linked sample records for testing.
-- Includes default fare settings; expired sessions are not imported.
-- For an existing database, import the separate additive demo seed instead.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  sex ENUM('male', 'female', 'other') DEFAULT NULL,
  weight DECIMAL(5,2) DEFAULT NULL,
  mobile_number VARCHAR(20) DEFAULT NULL,
  username VARCHAR(50) NOT NULL UNIQUE,
  email VARCHAR(150) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('lgu', 'driver', 'commuter') NOT NULL,
  status ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_sessions (
  session_id VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  expires INT UNSIGNED NOT NULL,
  data MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  PRIMARY KEY (session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE todas (
  toda_id INT AUTO_INCREMENT PRIMARY KEY,
  toda_name VARCHAR(150) NOT NULL UNIQUE,
  toda_code VARCHAR(50) DEFAULT NULL UNIQUE,
  president_user_id INT NOT NULL,
  barangay VARCHAR(150) NOT NULL,
  municipality VARCHAR(150) DEFAULT NULL,
  route_description TEXT NOT NULL,
  letter_of_intent_document VARCHAR(255) NOT NULL,
  officers_list_document VARCHAR(255) NOT NULL,
  members_list_document VARCHAR(255) DEFAULT NULL,
  barangay_approval_document VARCHAR(255) NOT NULL,
  status ENUM('pending', 'approved', 'rejected', 'inactive') NOT NULL DEFAULT 'pending',
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at DATETIME DEFAULT NULL,
  reviewed_by_user_id INT DEFAULT NULL,
  review_remarks TEXT DEFAULT NULL,
  approved_at DATETIME DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_todas_status (status),
  KEY idx_todas_president (president_user_id),
  CONSTRAINT fk_todas_president_user
    FOREIGN KEY (president_user_id) REFERENCES users(user_id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_todas_reviewed_by
    FOREIGN KEY (reviewed_by_user_id) REFERENCES users(user_id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE drivers (
  driver_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  toda_id INT DEFAULT NULL,
  membership_role ENUM('president', 'member') NOT NULL DEFAULT 'member',
  membership_status ENUM('not_applied', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'not_applied',
  license_number VARCHAR(50) NOT NULL UNIQUE,
  license_expiry_date DATE DEFAULT NULL,
  contact_number VARCHAR(20) DEFAULT NULL,
  driver_license_document VARCHAR(255) DEFAULT NULL,
  valid_id_document VARCHAR(255) DEFAULT NULL,
  membership_applied_at DATETIME DEFAULT NULL,
  membership_reviewed_at DATETIME DEFAULT NULL,
  membership_reviewed_by_user_id INT DEFAULT NULL,
  membership_remarks TEXT DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_drivers_toda_status (toda_id, membership_status),
  KEY idx_drivers_membership_role (membership_role),
  CONSTRAINT fk_drivers_user
    FOREIGN KEY (user_id) REFERENCES users(user_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_drivers_toda
    FOREIGN KEY (toda_id) REFERENCES todas(toda_id)
    ON DELETE SET NULL,
  CONSTRAINT fk_drivers_reviewed_by
    FOREIGN KEY (membership_reviewed_by_user_id) REFERENCES users(user_id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tricycles (
  tricycle_id INT AUTO_INCREMENT PRIMARY KEY,
  driver_id INT NOT NULL,
  toda_id INT DEFAULT NULL,
  body_number VARCHAR(50) DEFAULT NULL,
  plate_number VARCHAR(50) NOT NULL,
  make_model VARCHAR(100) DEFAULT NULL,
  color VARCHAR(50) DEFAULT NULL,
  engine_number VARCHAR(100) DEFAULT NULL,
  chassis_number VARCHAR(100) DEFAULT NULL,
  qr_code_value VARCHAR(255) DEFAULT NULL,
  franchise_expiry DATE DEFAULT NULL,
  status ENUM('pending', 'approved', 'rejected', 'expired', 'suspended') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tricycles_body_number (body_number),
  UNIQUE KEY uq_tricycles_plate_number (plate_number),
  UNIQUE KEY uq_tricycles_qr_code_value (qr_code_value),
  KEY idx_tricycles_driver_status (driver_id, status),
  KEY idx_tricycles_toda (toda_id),
  CONSTRAINT fk_tricycles_driver
    FOREIGN KEY (driver_id) REFERENCES drivers(driver_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_tricycles_toda
    FOREIGN KEY (toda_id) REFERENCES todas(toda_id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE franchises (
  franchise_id INT AUTO_INCREMENT PRIMARY KEY,
  tricycle_id INT NOT NULL,
  status ENUM('pending', 'approved', 'rejected', 'expired', 'revoked') NOT NULL DEFAULT 'pending',
  toda_certificate_document VARCHAR(255) NOT NULL,
  or_cr_document VARCHAR(255) NOT NULL,
  insurance_document VARCHAR(255) NOT NULL,
  issue_date DATE DEFAULT NULL,
  expiry_date DATE DEFAULT NULL,
  lgu_reference_no VARCHAR(100) DEFAULT NULL,
  reviewed_at DATETIME DEFAULT NULL,
  reviewed_by_user_id INT DEFAULT NULL,
  remarks TEXT DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_franchises_status (status),
  KEY idx_franchises_tricycle_status (tricycle_id, status),
  CONSTRAINT fk_franchises_tricycle
    FOREIGN KEY (tricycle_id) REFERENCES tricycles(tricycle_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_franchises_reviewed_by
    FOREIGN KEY (reviewed_by_user_id) REFERENCES users(user_id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE complaints (
  complaint_id INT AUTO_INCREMENT PRIMARY KEY,
  commuter_id INT DEFAULT NULL,
  tricycle_id INT NOT NULL,
  driver_id INT NOT NULL,
  complaint_type VARCHAR(100) DEFAULT NULL,
  description TEXT,
  date_reported TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  status ENUM('pending', 'resolved') DEFAULT 'pending',
  KEY idx_complaints_commuter (commuter_id),
  KEY idx_complaints_tricycle (tricycle_id),
  KEY idx_complaints_driver (driver_id),
  CONSTRAINT fk_complaints_commuter FOREIGN KEY (commuter_id) REFERENCES users(user_id) ON DELETE SET NULL,
  CONSTRAINT fk_complaints_tricycle FOREIGN KEY (tricycle_id) REFERENCES tricycles(tricycle_id),
  CONSTRAINT fk_complaints_driver FOREIGN KEY (driver_id) REFERENCES drivers(driver_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE ride_requests (
  request_id INT AUTO_INCREMENT PRIMARY KEY,
  commuter_id INT NOT NULL,
  pickup_location VARCHAR(255) NOT NULL,
  dropoff_location VARCHAR(255) NOT NULL,
  pickup_lat DECIMAL(10, 8) DEFAULT NULL,
  pickup_lng DECIMAL(11, 8) DEFAULT NULL,
  dropoff_lat DECIMAL(10, 8) DEFAULT NULL,
  dropoff_lng DECIMAL(11, 8) DEFAULT NULL,
  fare_amount DECIMAL(10, 2) DEFAULT NULL,
  request_time TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_at TIMESTAMP NULL DEFAULT NULL,
  arrived_at TIMESTAMP NULL DEFAULT NULL,
  started_at TIMESTAMP NULL DEFAULT NULL,
  completed_at TIMESTAMP NULL DEFAULT NULL,
  cancelled_at TIMESTAMP NULL DEFAULT NULL,
  assigned_driver_id INT DEFAULT NULL,
  status ENUM('waiting', 'accepted', 'arrived', 'in_progress', 'completed', 'cancelled') DEFAULT 'waiting',
  KEY idx_ride_requests_status (status),
  KEY idx_ride_requests_commuter (commuter_id),
  KEY idx_ride_requests_driver (assigned_driver_id),
  CONSTRAINT fk_ride_requests_commuter
    FOREIGN KEY (commuter_id) REFERENCES users(user_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ride_requests_driver
    FOREIGN KEY (assigned_driver_id) REFERENCES drivers(driver_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sos_alerts (
  alert_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  user_role ENUM('commuter', 'driver') NOT NULL,
  latitude DECIMAL(10, 8) DEFAULT NULL,
  longitude DECIMAL(11, 8) DEFAULT NULL,
  ride_id INT DEFAULT NULL,
  message TEXT,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  status ENUM('active', 'resolved') DEFAULT 'active',
  KEY idx_sos_alerts_user (user_id),
  CONSTRAINT fk_sos_alerts_user
    FOREIGN KEY (user_id) REFERENCES users(user_id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER $$

CREATE TRIGGER trg_todas_before_insert
BEFORE INSERT ON todas
FOR EACH ROW
BEGIN
  DECLARE president_role VARCHAR(20);
  DECLARE reviewer_role VARCHAR(20);

  SELECT role INTO president_role
  FROM users
  WHERE user_id = NEW.president_user_id
  LIMIT 1;

  IF president_role IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The selected TODA president account does not exist.';
  END IF;

  IF president_role <> 'driver' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only driver accounts can create a TODA record.';
  END IF;

  IF NEW.reviewed_by_user_id IS NOT NULL THEN
    SELECT role INTO reviewer_role
    FROM users
    WHERE user_id = NEW.reviewed_by_user_id
    LIMIT 1;

    IF reviewer_role IS NULL OR reviewer_role <> 'lgu' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only an LGU account can review a TODA application.';
    END IF;
  END IF;

  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_by_user_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A reviewed TODA application must have an LGU reviewer.';
  END IF;

  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_at IS NULL THEN
    SET NEW.reviewed_at = CURRENT_TIMESTAMP;
  END IF;

  IF NEW.status = 'approved' AND NEW.approved_at IS NULL THEN
    SET NEW.approved_at = CURRENT_TIMESTAMP;
  END IF;

  IF NEW.status <> 'approved' THEN
    SET NEW.approved_at = NULL;
  END IF;
END$$

CREATE TRIGGER trg_todas_before_update
BEFORE UPDATE ON todas
FOR EACH ROW
BEGIN
  DECLARE president_role VARCHAR(20);
  DECLARE reviewer_role VARCHAR(20);

  SELECT role INTO president_role
  FROM users
  WHERE user_id = NEW.president_user_id
  LIMIT 1;

  IF president_role IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The selected TODA president account does not exist.';
  END IF;

  IF president_role <> 'driver' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only driver accounts can own a TODA.';
  END IF;

  IF NEW.reviewed_by_user_id IS NOT NULL THEN
    SELECT role INTO reviewer_role
    FROM users
    WHERE user_id = NEW.reviewed_by_user_id
    LIMIT 1;

    IF reviewer_role IS NULL OR reviewer_role <> 'lgu' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only an LGU account can review a TODA application.';
    END IF;
  END IF;

  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_by_user_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A reviewed TODA application must have an LGU reviewer.';
  END IF;

  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_at IS NULL THEN
    SET NEW.reviewed_at = CURRENT_TIMESTAMP;
  END IF;

  IF NEW.status = 'approved' AND NEW.approved_at IS NULL THEN
    SET NEW.approved_at = CURRENT_TIMESTAMP;
  END IF;

  IF NEW.status <> 'approved' THEN
    SET NEW.approved_at = NULL;
  END IF;
END$$

CREATE TRIGGER trg_drivers_before_insert
BEFORE INSERT ON drivers
FOR EACH ROW
BEGIN
  DECLARE account_role VARCHAR(20);
  DECLARE toda_status VARCHAR(20);
  DECLARE toda_president_user_id INT;

  SELECT role INTO account_role
  FROM users
  WHERE user_id = NEW.user_id
  LIMIT 1;

  IF account_role IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The selected driver account does not exist.';
  END IF;

  IF account_role <> 'driver' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only users with role driver can have a driver profile.';
  END IF;

  IF NEW.membership_status IN ('pending', 'approved', 'rejected') THEN
    IF NEW.toda_id IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A TODA must be selected before membership can be processed.';
    END IF;

    IF NEW.driver_license_document IS NULL OR TRIM(NEW.driver_license_document) = '' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Driver membership requires a driver license document.';
    END IF;

    IF NEW.valid_id_document IS NULL OR TRIM(NEW.valid_id_document) = '' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Driver membership requires a valid ID document.';
    END IF;

    IF NEW.membership_applied_at IS NULL THEN
      SET NEW.membership_applied_at = CURRENT_TIMESTAMP;
    END IF;
  END IF;

  IF NEW.toda_id IS NOT NULL THEN
    SELECT status, president_user_id
      INTO toda_status, toda_president_user_id
    FROM todas
    WHERE toda_id = NEW.toda_id
    LIMIT 1;

    IF toda_status IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The selected TODA does not exist.';
    END IF;

    IF toda_status <> 'approved' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only approved TODAs can accept members.';
    END IF;

    IF NEW.membership_role = 'president' AND toda_president_user_id <> NEW.user_id THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The president membership must match the registered TODA president account.';
    END IF;
  END IF;

  IF NEW.membership_status = 'approved' AND NEW.membership_reviewed_at IS NULL THEN
    SET NEW.membership_reviewed_at = CURRENT_TIMESTAMP;
  END IF;
END$$

CREATE TRIGGER trg_drivers_before_update
BEFORE UPDATE ON drivers
FOR EACH ROW
BEGIN
  DECLARE account_role VARCHAR(20);
  DECLARE toda_status VARCHAR(20);
  DECLARE toda_president_user_id INT;

  SELECT role INTO account_role
  FROM users
  WHERE user_id = NEW.user_id
  LIMIT 1;

  IF account_role IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The selected driver account does not exist.';
  END IF;

  IF account_role <> 'driver' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only users with role driver can have a driver profile.';
  END IF;

  IF NEW.membership_status IN ('pending', 'approved', 'rejected') THEN
    IF NEW.toda_id IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A TODA must be selected before membership can be processed.';
    END IF;

    IF NEW.driver_license_document IS NULL OR TRIM(NEW.driver_license_document) = '' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Driver membership requires a driver license document.';
    END IF;

    IF NEW.valid_id_document IS NULL OR TRIM(NEW.valid_id_document) = '' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Driver membership requires a valid ID document.';
    END IF;

    IF NEW.membership_applied_at IS NULL THEN
      SET NEW.membership_applied_at = CURRENT_TIMESTAMP;
    END IF;
  END IF;

  IF NEW.toda_id IS NOT NULL THEN
    SELECT status, president_user_id
      INTO toda_status, toda_president_user_id
    FROM todas
    WHERE toda_id = NEW.toda_id
    LIMIT 1;

    IF toda_status IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The selected TODA does not exist.';
    END IF;

    IF toda_status <> 'approved' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only approved TODAs can accept members.';
    END IF;

    IF NEW.membership_role = 'president' AND toda_president_user_id <> NEW.user_id THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The president membership must match the registered TODA president account.';
    END IF;
  END IF;

  IF NEW.membership_status = 'approved' AND NEW.membership_reviewed_at IS NULL THEN
    SET NEW.membership_reviewed_at = CURRENT_TIMESTAMP;
  END IF;
END$$

CREATE TRIGGER trg_tricycles_before_insert
BEFORE INSERT ON tricycles
FOR EACH ROW
BEGIN
  DECLARE driver_membership_status VARCHAR(20);
  DECLARE driver_toda_id INT;

  SELECT membership_status, toda_id
    INTO driver_membership_status, driver_toda_id
  FROM drivers
  WHERE driver_id = NEW.driver_id
  LIMIT 1;

  IF driver_membership_status IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The selected driver profile does not exist.';
  END IF;

  IF driver_membership_status <> 'approved' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only approved TODA members can submit a tricycle for franchising.';
  END IF;

  IF driver_toda_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The driver must belong to an approved TODA before adding a tricycle.';
  END IF;

  IF NEW.toda_id IS NULL THEN
    SET NEW.toda_id = driver_toda_id;
  END IF;

  IF NEW.toda_id <> driver_toda_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The tricycle TODA must match the driver TODA membership.';
  END IF;
END$$

CREATE TRIGGER trg_tricycles_before_update
BEFORE UPDATE ON tricycles
FOR EACH ROW
BEGIN
  DECLARE driver_membership_status VARCHAR(20);
  DECLARE driver_toda_id INT;

  SELECT membership_status, toda_id
    INTO driver_membership_status, driver_toda_id
  FROM drivers
  WHERE driver_id = NEW.driver_id
  LIMIT 1;

  IF driver_membership_status IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The selected driver profile does not exist.';
  END IF;

  IF driver_membership_status <> 'approved' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only approved TODA members can keep a tricycle record in the franchise flow.';
  END IF;

  IF driver_toda_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The driver must belong to an approved TODA before updating a tricycle.';
  END IF;

  IF NEW.toda_id IS NULL THEN
    SET NEW.toda_id = driver_toda_id;
  END IF;

  IF NEW.toda_id <> driver_toda_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The tricycle TODA must match the driver TODA membership.';
  END IF;
END$$

CREATE TRIGGER trg_franchises_before_insert
BEFORE INSERT ON franchises
FOR EACH ROW
BEGIN
  DECLARE linked_driver_id INT;
  DECLARE driver_membership_status VARCHAR(20);
  DECLARE reviewer_role VARCHAR(20);

  SELECT driver_id
    INTO linked_driver_id
  FROM tricycles
  WHERE tricycle_id = NEW.tricycle_id
  LIMIT 1;

  IF linked_driver_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The selected tricycle does not exist.';
  END IF;

  SELECT membership_status
    INTO driver_membership_status
  FROM drivers
  WHERE driver_id = linked_driver_id
  LIMIT 1;

  IF driver_membership_status <> 'approved' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only approved TODA members can apply for a franchise.';
  END IF;

  IF NEW.reviewed_by_user_id IS NOT NULL THEN
    SELECT role
      INTO reviewer_role
    FROM users
    WHERE user_id = NEW.reviewed_by_user_id
    LIMIT 1;

    IF reviewer_role IS NULL OR reviewer_role <> 'lgu' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only an LGU account can review a franchise application.';
    END IF;
  END IF;

  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_by_user_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A reviewed franchise application must have an LGU reviewer.';
  END IF;

  IF NEW.status = 'approved' THEN
    IF NEW.issue_date IS NULL OR NEW.expiry_date IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An approved franchise must have issue and expiry dates.';
    END IF;

    IF NEW.expiry_date <= NEW.issue_date THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Franchise expiry must be later than the issue date.';
    END IF;

    IF NEW.lgu_reference_no IS NULL OR TRIM(NEW.lgu_reference_no) = '' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An approved franchise must have an LGU reference number.';
    END IF;
  END IF;

  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_at IS NULL THEN
    SET NEW.reviewed_at = CURRENT_TIMESTAMP;
  END IF;
END$$

CREATE TRIGGER trg_franchises_before_update
BEFORE UPDATE ON franchises
FOR EACH ROW
BEGIN
  DECLARE linked_driver_id INT;
  DECLARE driver_membership_status VARCHAR(20);
  DECLARE reviewer_role VARCHAR(20);

  SELECT driver_id
    INTO linked_driver_id
  FROM tricycles
  WHERE tricycle_id = NEW.tricycle_id
  LIMIT 1;

  IF linked_driver_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The selected tricycle does not exist.';
  END IF;

  SELECT membership_status
    INTO driver_membership_status
  FROM drivers
  WHERE driver_id = linked_driver_id
  LIMIT 1;

  IF driver_membership_status <> 'approved' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only approved TODA members can keep a franchise application.';
  END IF;

  IF NEW.reviewed_by_user_id IS NOT NULL THEN
    SELECT role
      INTO reviewer_role
    FROM users
    WHERE user_id = NEW.reviewed_by_user_id
    LIMIT 1;

    IF reviewer_role IS NULL OR reviewer_role <> 'lgu' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only an LGU account can review a franchise application.';
    END IF;
  END IF;

  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_by_user_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A reviewed franchise application must have an LGU reviewer.';
  END IF;

  IF NEW.status = 'approved' THEN
    IF NEW.issue_date IS NULL OR NEW.expiry_date IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An approved franchise must have issue and expiry dates.';
    END IF;

    IF NEW.expiry_date <= NEW.issue_date THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Franchise expiry must be later than the issue date.';
    END IF;

    IF NEW.lgu_reference_no IS NULL OR TRIM(NEW.lgu_reference_no) = '' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An approved franchise must have an LGU reference number.';
    END IF;
  END IF;

  IF NEW.status IN ('approved', 'rejected') AND NEW.reviewed_at IS NULL THEN
    SET NEW.reviewed_at = CURRENT_TIMESTAMP;
  END IF;
END$$

CREATE TRIGGER trg_franchises_after_insert
AFTER INSERT ON franchises
FOR EACH ROW
BEGIN
  IF NEW.status = 'approved' THEN
    UPDATE tricycles
    SET status = 'approved',
        franchise_expiry = NEW.expiry_date
    WHERE tricycle_id = NEW.tricycle_id;
  ELSEIF NEW.status = 'rejected' THEN
    UPDATE tricycles
    SET status = 'rejected',
        franchise_expiry = NULL
    WHERE tricycle_id = NEW.tricycle_id;
  ELSE
    UPDATE tricycles
    SET status = 'pending'
    WHERE tricycle_id = NEW.tricycle_id;
  END IF;
END$$

CREATE TRIGGER trg_franchises_after_update
AFTER UPDATE ON franchises
FOR EACH ROW
BEGIN
  IF NEW.status = 'approved' THEN
    UPDATE tricycles
    SET status = 'approved',
        franchise_expiry = NEW.expiry_date
    WHERE tricycle_id = NEW.tricycle_id;
  ELSEIF NEW.status = 'rejected' THEN
    UPDATE tricycles
    SET status = 'rejected',
        franchise_expiry = NULL
    WHERE tricycle_id = NEW.tricycle_id;
  ELSEIF NEW.status = 'expired' THEN
    UPDATE tricycles
    SET status = 'expired',
        franchise_expiry = NEW.expiry_date
    WHERE tricycle_id = NEW.tricycle_id;
  ELSEIF NEW.status = 'revoked' THEN
    UPDATE tricycles
    SET status = 'suspended',
        franchise_expiry = NULL
    WHERE tricycle_id = NEW.tricycle_id;
  ELSE
    UPDATE tricycles
    SET status = 'pending'
    WHERE tricycle_id = NEW.tricycle_id;
  END IF;
END$$

DELIMITER ;

-- =================================================================
-- Fare & Ratings
-- =================================================================

CREATE TABLE fare_settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  base_fare DECIMAL(10, 2) NOT NULL DEFAULT 20.00,
  base_distance_km DECIMAL(6, 2) NOT NULL DEFAULT 3.00,
  per_km_rate DECIMAL(10, 2) NOT NULL DEFAULT 0.50,
  effective_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  set_by_admin_id INT DEFAULT NULL,
  CONSTRAINT fk_fare_admin
    FOREIGN KEY (set_by_admin_id) REFERENCES users(user_id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Insert initial seed fare data
INSERT INTO fare_settings (base_fare, base_distance_km, per_km_rate) VALUES (20.00, 3.00, 0.50);

CREATE TABLE ride_ratings (
  rating_id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL UNIQUE,
  driver_id INT NOT NULL,
  commuter_id INT NOT NULL,
  rating_value INT NOT NULL CHECK (rating_value >= 1 AND rating_value <= 5),
  feedback TEXT DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rating_request
    FOREIGN KEY (request_id) REFERENCES ride_requests(request_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_rating_driver
    FOREIGN KEY (driver_id) REFERENCES drivers(driver_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_rating_commuter
    FOREIGN KEY (commuter_id) REFERENCES users(user_id)
    ON DELETE CASCADE,
  KEY idx_rating_driver (driver_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- User accounts preserved from the original dump.
INSERT INTO `users` (`user_id`, `full_name`, `username`, `email`, `password`, `role`, `status`, `created_at`) VALUES
(5, 'John Ley Lucky Vasquez', 'leyzvasquez', 'leyzvasquez@gmail.com', '$2b$12$0qyt6PD3BW8nKzdK2m2pjuuaHM1tUnLftvUGjH9Y1i/VEs8BRyjWC', 'commuter', 'active', '2026-03-14 13:24:45'),
(6, 'John Ley Lucky Vasquez', 'jleyvasquez', 'jley.vasquez@gmail.com', '$2b$12$O94k/tMN/6NT9YqKv/V70ur/ST/sBp/MRqXkpTjUtPW0UTG5NOgim', 'commuter', 'active', '2026-03-14 13:43:01');

-- Demo data fbf667ac (login details are in the separate demo accounts file).
START TRANSACTION;

INSERT INTO users (full_name, username, email, password, role, status)
SELECT 'Demo LGU Officer', 'demo_lgu_fbf667ac', 'demo.lgu.fbf667ac@example.invalid', '$2b$12$rkkO/k3p/RAWU.CB8Ioz3eWxDpFa48JiUhgP7WhcRAkv2usMixGqO', 'lgu', 'active'
FROM DUAL
WHERE NOT EXISTS (
  SELECT 1 FROM users WHERE username = 'demo_lgu_fbf667ac' OR email = 'demo.lgu.fbf667ac@example.invalid'
);

INSERT INTO users (full_name, username, email, password, role, status)
SELECT 'Demo TODA President', 'demo_president_fbf667ac', 'demo.president.fbf667ac@example.invalid', '$2b$12$XX8z6b2A2S6odQX.XgJKhecCeeS9nEcOldpggPUmD1qaLwMoqq3hG', 'driver', 'active'
FROM DUAL
WHERE NOT EXISTS (
  SELECT 1 FROM users WHERE username = 'demo_president_fbf667ac' OR email = 'demo.president.fbf667ac@example.invalid'
);

INSERT INTO users (full_name, username, email, password, role, status)
SELECT 'Demo Tricycle Driver', 'demo_driver_fbf667ac', 'demo.driver.fbf667ac@example.invalid', '$2b$12$UgqX4qPSFFauem0V6eABM.cczCqQ/kCiK5p8sJmupBFqJT.TdkGPq', 'driver', 'active'
FROM DUAL
WHERE NOT EXISTS (
  SELECT 1 FROM users WHERE username = 'demo_driver_fbf667ac' OR email = 'demo.driver.fbf667ac@example.invalid'
);

INSERT INTO users (full_name, username, email, password, role, status)
SELECT 'Demo Commuter', 'demo_commuter_fbf667ac', 'demo.commuter.fbf667ac@example.invalid', '$2b$12$SKgeTZjrmTKdiRiFEh29muKsLjAtRH8PWzbKM5/cRZn1g9za9aegm', 'commuter', 'active'
FROM DUAL
WHERE NOT EXISTS (
  SELECT 1 FROM users WHERE username = 'demo_commuter_fbf667ac' OR email = 'demo.commuter.fbf667ac@example.invalid'
);

SET @demo_lgu_id = (SELECT user_id FROM users WHERE username = 'demo_lgu_fbf667ac' AND email = 'demo.lgu.fbf667ac@example.invalid' AND role = 'lgu' LIMIT 1);
SET @demo_president_id = (SELECT user_id FROM users WHERE username = 'demo_president_fbf667ac' AND email = 'demo.president.fbf667ac@example.invalid' AND role = 'driver' LIMIT 1);
SET @demo_driver_user_id = (SELECT user_id FROM users WHERE username = 'demo_driver_fbf667ac' AND email = 'demo.driver.fbf667ac@example.invalid' AND role = 'driver' LIMIT 1);
SET @demo_commuter_id = (SELECT user_id FROM users WHERE username = 'demo_commuter_fbf667ac' AND email = 'demo.commuter.fbf667ac@example.invalid' AND role = 'commuter' LIMIT 1);

INSERT INTO todas (
  toda_name, toda_code, president_user_id, barangay, municipality, route_description,
  letter_of_intent_document, officers_list_document, barangay_approval_document,
  status, reviewed_at, reviewed_by_user_id, approved_at
)
SELECT 'TrikeSecure Demo TODA fbf667ac', 'DEMO-fbf667ac', @demo_president_id,
  'Wawa', 'Nasugbu', 'Demo route around Nasugbu town center',
  '/uploads/demo-only-document-not-provided.pdf', '/uploads/demo-only-document-not-provided.pdf', '/uploads/demo-only-document-not-provided.pdf',
  'approved', NOW(), @demo_lgu_id, NOW()
FROM DUAL
WHERE @demo_president_id IS NOT NULL AND @demo_lgu_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM todas WHERE toda_code = 'DEMO-fbf667ac');

SET @demo_toda_id = (SELECT toda_id FROM todas WHERE toda_code = 'DEMO-fbf667ac' LIMIT 1);

INSERT INTO drivers (
  user_id, toda_id, membership_role, membership_status, license_number,
  license_expiry_date, driver_license_document, valid_id_document,
  membership_applied_at, membership_reviewed_at, membership_reviewed_by_user_id
)
SELECT @demo_president_id, @demo_toda_id, 'president', 'approved', 'DEMO-LIC-P-fbf667ac',
  DATE_ADD(CURDATE(), INTERVAL 3 YEAR), '/uploads/demo-only-document-not-provided.pdf', '/uploads/demo-only-document-not-provided.pdf',
  NOW(), NOW(), @demo_lgu_id
FROM DUAL
WHERE @demo_president_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM drivers WHERE user_id = @demo_president_id);

INSERT INTO drivers (
  user_id, toda_id, membership_role, membership_status, license_number,
  license_expiry_date, driver_license_document, valid_id_document,
  membership_applied_at, membership_reviewed_at, membership_reviewed_by_user_id
)
SELECT @demo_driver_user_id, @demo_toda_id, 'member', 'approved', 'DEMO-LIC-D-fbf667ac',
  DATE_ADD(CURDATE(), INTERVAL 3 YEAR), '/uploads/demo-only-document-not-provided.pdf', '/uploads/demo-only-document-not-provided.pdf',
  NOW(), NOW(), @demo_president_id
FROM DUAL
WHERE @demo_driver_user_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM drivers WHERE user_id = @demo_driver_user_id);

SET @demo_driver_id = (SELECT driver_id FROM drivers WHERE user_id = @demo_driver_user_id LIMIT 1);

INSERT INTO tricycles (
  driver_id, toda_id, body_number, plate_number, make_model, color, qr_code_value, status
)
SELECT @demo_driver_id, @demo_toda_id, 'DEMO-fbf667ac', 'DEMO-PLATE-fbf667ac',
  'Demo tricycle', 'Blue', 'DEMO-QR-fbf667ac', 'pending'
FROM DUAL
WHERE @demo_driver_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM tricycles WHERE plate_number = 'DEMO-PLATE-fbf667ac');

SET @demo_tricycle_id = (SELECT tricycle_id FROM tricycles WHERE plate_number = 'DEMO-PLATE-fbf667ac' LIMIT 1);

INSERT INTO franchises (
  tricycle_id, status, toda_certificate_document, or_cr_document, insurance_document,
  issue_date, expiry_date, lgu_reference_no, reviewed_at, reviewed_by_user_id, remarks
)
SELECT @demo_tricycle_id, 'approved', '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf', '/uploads/demo-only-document-not-provided.pdf',
  CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 YEAR), 'DEMO-FR-fbf667ac',
  NOW(), @demo_lgu_id, 'Demo only: not a real franchise approval.'
FROM DUAL
WHERE @demo_tricycle_id IS NOT NULL AND @demo_lgu_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM franchises WHERE lgu_reference_no = 'DEMO-FR-fbf667ac');

INSERT INTO fare_settings (base_fare, base_distance_km, per_km_rate)
SELECT 20.00, 3.00, 0.50 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM fare_settings);

INSERT INTO ride_requests (
  commuter_id, pickup_location, dropoff_location, pickup_lat, pickup_lng,
  dropoff_lat, dropoff_lng, fare_amount, request_time, accepted_at,
  arrived_at, started_at, completed_at, assigned_driver_id, status
)
SELECT @demo_commuter_id, 'Demo Nasugbu Plaza fbf667ac', 'Demo Nasugbu Public Market',
  14.07280000, 120.63220000, 14.06970000, 120.63360000, 45.00,
  NOW() - INTERVAL 2 HOUR, NOW() - INTERVAL 110 MINUTE,
  NOW() - INTERVAL 105 MINUTE, NOW() - INTERVAL 100 MINUTE,
  NOW() - INTERVAL 85 MINUTE, @demo_driver_id, 'completed'
FROM DUAL
WHERE @demo_commuter_id IS NOT NULL AND @demo_driver_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_requests WHERE pickup_location = 'Demo Nasugbu Plaza fbf667ac');

SET @demo_ride_id = (SELECT request_id FROM ride_requests WHERE pickup_location = 'Demo Nasugbu Plaza fbf667ac' LIMIT 1);

INSERT INTO ride_ratings (request_id, driver_id, commuter_id, rating_value, feedback)
SELECT @demo_ride_id, @demo_driver_id, @demo_commuter_id, 5,
  'Demo only: sample positive rating.'
FROM DUAL
WHERE @demo_ride_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_ratings WHERE request_id = @demo_ride_id);

INSERT INTO complaints (
  commuter_id, tricycle_id, driver_id, complaint_type, description, status
)
SELECT @demo_commuter_id, @demo_tricycle_id, @demo_driver_id,
  'Demo complaint', 'Demo only (fbf667ac): sample route complaint for testing.', 'pending'
FROM DUAL
WHERE @demo_commuter_id IS NOT NULL AND @demo_tricycle_id IS NOT NULL AND @demo_driver_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM complaints WHERE description = 'Demo only (fbf667ac): sample route complaint for testing.');

COMMIT;

SELECT 'fbf667ac' AS demo_seed_id,
  @demo_lgu_id AS lgu_user_id,
  @demo_president_id AS president_user_id,
  @demo_driver_id AS driver_id,
  @demo_commuter_id AS commuter_user_id,
  @demo_toda_id AS toda_id,
  @demo_tricycle_id AS tricycle_id,
  @demo_ride_id AS completed_ride_id;

-- More TrikeSecure demo data for seed fbf667ac.
-- Select the existing database in phpMyAdmin before importing.
-- Requires the original fbf667ac demo users, drivers, and TODA.
-- All document paths are placeholders. Re-importing skips existing sample rows.

START TRANSACTION;

SET @demo_lgu_id = (SELECT user_id FROM users WHERE username = 'demo_lgu_fbf667ac' AND role = 'lgu' LIMIT 1);
SET @demo_president_user_id = (SELECT user_id FROM users WHERE username = 'demo_president_fbf667ac' AND role = 'driver' LIMIT 1);
SET @demo_driver_user_id = (SELECT user_id FROM users WHERE username = 'demo_driver_fbf667ac' AND role = 'driver' LIMIT 1);
SET @demo_commuter_id = (SELECT user_id FROM users WHERE username = 'demo_commuter_fbf667ac' AND role = 'commuter' LIMIT 1);
SET @demo_toda_id = (SELECT toda_id FROM todas WHERE toda_code = 'DEMO-fbf667ac' LIMIT 1);
SET @demo_president_driver_id = (SELECT driver_id FROM drivers WHERE user_id = @demo_president_user_id AND toda_id = @demo_toda_id LIMIT 1);
SET @demo_driver_id = (SELECT driver_id FROM drivers WHERE user_id = @demo_driver_user_id AND toda_id = @demo_toda_id LIMIT 1);

INSERT INTO tricycles (
  driver_id, toda_id, body_number, plate_number, make_model, color, qr_code_value, status
)
SELECT @demo_president_driver_id, @demo_toda_id, 'DEMO-fbf667ac-P1', 'DEMO-PLATE-P1-fbf667ac', 'Bajaj RE', 'Red', 'DEMO-QR-P1-fbf667ac', 'pending'
FROM DUAL
WHERE @demo_president_driver_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM tricycles WHERE plate_number = 'DEMO-PLATE-P1-fbf667ac');

SET @demo_extra_tricycle_id = (SELECT tricycle_id FROM tricycles WHERE plate_number = 'DEMO-PLATE-P1-fbf667ac' LIMIT 1);

INSERT INTO franchises (
  tricycle_id, status, toda_certificate_document, or_cr_document, insurance_document,
  issue_date, expiry_date, lgu_reference_no, reviewed_at, reviewed_by_user_id, remarks
)
SELECT @demo_extra_tricycle_id, 'approved',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 YEAR), 'DEMO-FR-P1-fbf667ac', NOW(), @demo_lgu_id,
  'Demo only: no real franchise documents or approval.'
FROM DUAL
WHERE @demo_extra_tricycle_id IS NOT NULL AND @demo_lgu_id IS NOT NULL 
  AND NOT EXISTS (SELECT 1 FROM franchises WHERE tricycle_id = @demo_extra_tricycle_id);

INSERT INTO tricycles (
  driver_id, toda_id, body_number, plate_number, make_model, color, qr_code_value, status
)
SELECT @demo_driver_id, @demo_toda_id, 'DEMO-fbf667ac-D2', 'DEMO-PLATE-D2-fbf667ac', 'TVS King', 'Yellow', 'DEMO-QR-D2-fbf667ac', 'pending'
FROM DUAL
WHERE @demo_driver_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM tricycles WHERE plate_number = 'DEMO-PLATE-D2-fbf667ac');

SET @demo_extra_tricycle_id = (SELECT tricycle_id FROM tricycles WHERE plate_number = 'DEMO-PLATE-D2-fbf667ac' LIMIT 1);

INSERT INTO franchises (
  tricycle_id, status, toda_certificate_document, or_cr_document, insurance_document,
  issue_date, expiry_date, lgu_reference_no, reviewed_at, reviewed_by_user_id, remarks
)
SELECT @demo_extra_tricycle_id, 'approved',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 YEAR), 'DEMO-FR-D2-fbf667ac', NOW(), @demo_lgu_id,
  'Demo only: no real franchise documents or approval.'
FROM DUAL
WHERE @demo_extra_tricycle_id IS NOT NULL AND @demo_lgu_id IS NOT NULL 
  AND NOT EXISTS (SELECT 1 FROM franchises WHERE tricycle_id = @demo_extra_tricycle_id);

INSERT INTO tricycles (
  driver_id, toda_id, body_number, plate_number, make_model, color, qr_code_value, status
)
SELECT @demo_driver_id, @demo_toda_id, 'DEMO-fbf667ac-D3', 'DEMO-PLATE-D3-fbf667ac', 'Bajaj RE', 'Green', 'DEMO-QR-D3-fbf667ac', 'pending'
FROM DUAL
WHERE @demo_driver_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM tricycles WHERE plate_number = 'DEMO-PLATE-D3-fbf667ac');

SET @demo_extra_tricycle_id = (SELECT tricycle_id FROM tricycles WHERE plate_number = 'DEMO-PLATE-D3-fbf667ac' LIMIT 1);

INSERT INTO franchises (
  tricycle_id, status, toda_certificate_document, or_cr_document, insurance_document,
  issue_date, expiry_date, lgu_reference_no, reviewed_at, reviewed_by_user_id, remarks
)
SELECT @demo_extra_tricycle_id, 'approved',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 YEAR), 'DEMO-FR-D3-fbf667ac', NOW(), @demo_lgu_id,
  'Demo only: no real franchise documents or approval.'
FROM DUAL
WHERE @demo_extra_tricycle_id IS NOT NULL AND @demo_lgu_id IS NOT NULL 
  AND NOT EXISTS (SELECT 1 FROM franchises WHERE tricycle_id = @demo_extra_tricycle_id);

INSERT INTO tricycles (
  driver_id, toda_id, body_number, plate_number, make_model, color, qr_code_value, status
)
SELECT @demo_president_driver_id, @demo_toda_id, 'DEMO-fbf667ac-P2', 'DEMO-PLATE-P2-fbf667ac', 'Piaggio Ape', 'White', 'DEMO-QR-P2-fbf667ac', 'pending'
FROM DUAL
WHERE @demo_president_driver_id IS NOT NULL AND @demo_toda_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM tricycles WHERE plate_number = 'DEMO-PLATE-P2-fbf667ac');

SET @demo_extra_tricycle_id = (SELECT tricycle_id FROM tricycles WHERE plate_number = 'DEMO-PLATE-P2-fbf667ac' LIMIT 1);

INSERT INTO franchises (
  tricycle_id, status, toda_certificate_document, or_cr_document, insurance_document,
  issue_date, expiry_date, lgu_reference_no, reviewed_at, reviewed_by_user_id, remarks
)
SELECT @demo_extra_tricycle_id, 'pending',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  '/uploads/demo-only-document-not-provided.pdf',
  NULL, NULL, NULL, NULL, NULL,
  'Demo only: no real franchise documents or approval.'
FROM DUAL
WHERE @demo_extra_tricycle_id IS NOT NULL 
  AND NOT EXISTS (SELECT 1 FROM franchises WHERE tricycle_id = @demo_extra_tricycle_id);

INSERT INTO ride_requests (
  commuter_id, pickup_location, dropoff_location, pickup_lat, pickup_lng,
  dropoff_lat, dropoff_lng, fare_amount, request_time, accepted_at,
  arrived_at, started_at, completed_at, assigned_driver_id, status
)
SELECT @demo_commuter_id, 'Demo extra fbf667ac: Nasugbu Plaza', 'Demo Barangay Wawa',
  14.07280000, 120.63220000, 14.07500000, 120.62600000, 38.00,
  NOW() - INTERVAL 1 DAY, NOW() - INTERVAL 1 DAY + INTERVAL 5 MINUTE,
  NOW() - INTERVAL 1 DAY + INTERVAL 10 MINUTE,
  NOW() - INTERVAL 1 DAY + INTERVAL 12 MINUTE,
  NOW() - INTERVAL 1 DAY + INTERVAL 35 MINUTE,
  @demo_president_driver_id, 'completed'
FROM DUAL
WHERE @demo_commuter_id IS NOT NULL AND @demo_president_driver_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_requests WHERE pickup_location = 'Demo extra fbf667ac: Nasugbu Plaza');

INSERT INTO ride_requests (
  commuter_id, pickup_location, dropoff_location, pickup_lat, pickup_lng,
  dropoff_lat, dropoff_lng, fare_amount, request_time, accepted_at,
  arrived_at, started_at, completed_at, assigned_driver_id, status
)
SELECT @demo_commuter_id, 'Demo extra fbf667ac: Public Market', 'Demo Nasugbu Hospital',
  14.06970000, 120.63360000, 14.07730000, 120.62890000, 52.00,
  NOW() - INTERVAL 3 DAY, NOW() - INTERVAL 3 DAY + INTERVAL 4 MINUTE,
  NOW() - INTERVAL 3 DAY + INTERVAL 8 MINUTE,
  NOW() - INTERVAL 3 DAY + INTERVAL 10 MINUTE,
  NOW() - INTERVAL 3 DAY + INTERVAL 38 MINUTE,
  @demo_driver_id, 'completed'
FROM DUAL
WHERE @demo_commuter_id IS NOT NULL AND @demo_driver_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_requests WHERE pickup_location = 'Demo extra fbf667ac: Public Market');

SET @demo_extra_ride_id = (SELECT request_id FROM ride_requests WHERE pickup_location = 'Demo extra fbf667ac: Nasugbu Plaza' LIMIT 1);

INSERT INTO ride_ratings (request_id, driver_id, commuter_id, rating_value, feedback)
SELECT @demo_extra_ride_id, @demo_president_driver_id, @demo_commuter_id, 4,
  'Demo only: sample completed trip feedback.'
FROM DUAL
WHERE @demo_extra_ride_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM ride_ratings WHERE request_id = @demo_extra_ride_id);

COMMIT;
