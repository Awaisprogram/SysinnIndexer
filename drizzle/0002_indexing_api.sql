ALTER TABLE "processing_queue" DROP CONSTRAINT IF EXISTS "queue_action_chk"
--> statement-breakpoint
ALTER TABLE "processing_queue" ADD CONSTRAINT "queue_action_chk" CHECK ("action" in ('gsc_inspect', 'indexnow_submit', 'seo_audit', 'indexing_api'))
