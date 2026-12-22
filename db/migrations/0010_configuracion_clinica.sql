-- Configuración confirmada por la clínica el 22/12/2026 (ADR 0034).
-- Límite de luminometría: hasta 50 RLU cumple.
INSERT INTO `settings` (`key`, `value_json`, `version`, `changed_by`, `changed_at`)
	SELECT 'round.rlu_limit', '{"value":50,"source":"ADR 0034"}', 1, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now')
	WHERE NOT EXISTS (SELECT 1 FROM `settings` WHERE `key` = 'round.rlu_limit');
--> statement-breakpoint
-- Metas de cobertura y rondas firmadas: dejan de ser un ejemplo.
UPDATE `kpi_targets` SET `is_example` = 0
	WHERE `kpi_key` IN ('coverage', 'signed_rounds') AND `unit_id` IS NULL AND `target_x1000` = 950;
--> statement-breakpoint
-- Política de firma aprobada: versión nueva, solo si sigue vigente el texto de EJEMPLO.
INSERT INTO `signature_policies` (`id`, `version`, `title`, `body`, `acceptance_text`, `is_example`, `published_by`, `published_at`)
	SELECT '01a29ec0-2000-7000-8000-000000000034', p.version + 1, 'Política de firma electrónica', '1. Alcance. Esta política regula la firma electrónica de la ronda de actividades de desincrustación de habitaciones y equipos biomédicos.
2. Marco legal. Se aplica la Ley 527 de 1999 y el Decreto 2364 de 2012, compilado en el Decreto Único Reglamentario 1074 de 2015.
3. Identificación. Quien entrega, quien recibe y quien revisa escriben su nombre y su cargo, y firman en la pantalla.
4. Integridad. Cada firma guarda la hora y el resumen criptográfico (SHA-256) de la ronda que la persona vio. Una ronda cerrada solo admite adendas.', p.acceptance_text, 0, NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now')
	FROM `signature_policies` p WHERE p.version = (SELECT MAX(version) FROM `signature_policies`) AND p.is_example = 1;
