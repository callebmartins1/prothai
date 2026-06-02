-- Schema e dados para MySQL (importar no MySQL Workbench)

CREATE DATABASE IF NOT EXISTS `muaythai` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
USE `muaythai`;

CREATE TABLE IF NOT EXISTS `students` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(255) NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(50) NOT NULL,
  `password` VARCHAR(255) NOT NULL,
  `role` VARCHAR(50) NOT NULL DEFAULT 'student',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_students_email` (`email`),
  UNIQUE KEY `idx_students_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `plans` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `slug` VARCHAR(255) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `price` DECIMAL(10,2) NOT NULL,
  `billing_period` VARCHAR(50) NOT NULL,
  `description` TEXT NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_plans_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `memberships` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `student_id` INT NOT NULL,
  `plan_id` INT NOT NULL,
  `status` VARCHAR(50) NOT NULL,
  `started_at` TIMESTAMP NOT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `end_reason` TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `idx_memberships_student_id` (`student_id`),
  KEY `idx_memberships_plan_id` (`plan_id`),
  KEY `idx_memberships_status` (`status`),
  CONSTRAINT `fk_memberships_student` FOREIGN KEY (`student_id`) REFERENCES `students` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_memberships_plan` FOREIGN KEY (`plan_id`) REFERENCES `plans` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT INTO `plans` (`slug`, `name`, `price`, `billing_period`, `description`)
VALUES
  ('starter', 'Starter', 129.90, 'mes', 'Plano de entrada com duas aulas por semana.'),
  ('fighter', 'Fighter', 189.90, 'mes', 'Plano mais escolhido com aulas ilimitadas.'),
  ('champion', 'Champion', 279.90, 'mes', 'Plano premium com foco em performance.');

INSERT INTO `students` (`name`, `email`, `phone`, `password`, `role`)
VALUES
  ('Administrador ProThai', 'admin@prothai.com.br', '(11) 90000-0000', 'admin123', 'admin'),
  ('Kaique Demo', 'demo@warriorsclub.com.br', '(11) 97777-8844', '1234', 'student');

COMMIT;
