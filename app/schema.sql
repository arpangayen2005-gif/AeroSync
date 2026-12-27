CREATE TABLE IF NOT EXISTS operators (
    id INT AUTO_INCREMENT PRIMARY KEY,
    display_name VARCHAR(60) NOT NULL,
    email VARCHAR(160) NOT NULL UNIQUE,
    pass_hash VARCHAR(255) NOT NULL,
    role VARCHAR(16) NOT NULL,
    enabled TINYINT NOT NULL DEFAULT 1
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS simulation (
    id INT PRIMARY KEY,
    sim_second INT NOT NULL,
    updated_at BIGINT NOT NULL,
    speed INT NOT NULL,
    weather VARCHAR(20) NOT NULL,
    revision BIGINT NOT NULL DEFAULT 0,
    day_label VARCHAR(20) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS flights (
    id INT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(8) NOT NULL UNIQUE,
    carrier VARCHAR(42) NOT NULL,
    direction VARCHAR(12) NOT NULL,
    city VARCHAR(50) NOT NULL,
    airport CHAR(3) NOT NULL,
    aircraft VARCHAR(20) NOT NULL,
    scheduled INT NOT NULL,
    eta INT NOT NULL,
    gate VARCHAR(4) NOT NULL,
    runway VARCHAR(4) NOT NULL,
    pax INT NOT NULL,
    cancelled TINYINT NOT NULL DEFAULT 0,
    reason VARCHAR(64) NOT NULL DEFAULT '',
    INDEX timeline (eta)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS passengers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    flight_id INT NOT NULL,
    full_name VARCHAR(60) NOT NULL,
    seat VARCHAR(5) NOT NULL,
    ref CHAR(8) NOT NULL UNIQUE,
    checked_at INT NOT NULL,
    FOREIGN KEY (flight_id) REFERENCES flights(id) ON DELETE CASCADE,
    UNIQUE KEY seat_assignment (flight_id,seat)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS bags (
    id INT AUTO_INCREMENT PRIMARY KEY,
    passenger_id INT NOT NULL,
    tag CHAR(10) NOT NULL UNIQUE,
    kg INT NOT NULL,
    stage INT NOT NULL DEFAULT 0,
    FOREIGN KEY (passenger_id) REFERENCES passengers(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS activity (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    moment INT NOT NULL,
    kind VARCHAR(24) NOT NULL,
    title VARCHAR(125) NOT NULL,
    detail VARCHAR(180) NOT NULL,
    actor VARCHAR(60) NOT NULL
) ENGINE=InnoDB;
