-- La bitácora de auditoría es solo de inserción (§4.10).
CREATE TRIGGER `audit_log_no_update` BEFORE UPDATE ON `audit_log`
BEGIN
	SELECT RAISE(ABORT, 'audit_log es solo de inserción');
END;
--> statement-breakpoint
CREATE TRIGGER `audit_log_no_delete` BEFORE DELETE ON `audit_log`
BEGIN
	SELECT RAISE(ABORT, 'audit_log es solo de inserción');
END;
--> statement-breakpoint
-- Las lecturas ATP nunca se modifican ni se borran: las correcciones van como adenda (§3).
CREATE TRIGGER `atp_readings_no_update` BEFORE UPDATE ON `atp_readings`
BEGIN
	SELECT RAISE(ABORT, 'atp_readings es inmutable; use una adenda');
END;
--> statement-breakpoint
CREATE TRIGGER `atp_readings_no_delete` BEFORE DELETE ON `atp_readings`
BEGIN
	SELECT RAISE(ABORT, 'atp_readings es inmutable; use una adenda');
END;
--> statement-breakpoint
-- Los registros operativos no se borran físicamente (§10).
CREATE TRIGGER `work_orders_no_delete` BEFORE DELETE ON `work_orders`
BEGIN
	SELECT RAISE(ABORT, 'work_orders no admite borrado físico');
END;
