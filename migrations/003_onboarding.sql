-- Preserve existing profiles; only the new explicit completion action completes new accounts.
ALTER TABLE learner_profiles ALTER COLUMN entry DROP NOT NULL;
ALTER TABLE learner_profiles
 ADD COLUMN work_experience text CHECK (work_experience IN ('starting','1-3','3-5','5-10','10+')),
 ADD COLUMN learning_mode text CHECK (learning_mode IN ('light','structured','organize')),
 ADD COLUMN learning_intent text NOT NULL DEFAULT '' CHECK (length(learning_intent) <= 1000),
 ADD COLUMN onboarding_step smallint NOT NULL DEFAULT 0 CHECK (onboarding_step BETWEEN 0 AND 3),
 ADD COLUMN onboarding_completed boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT learning_mode_or_intent CHECK (learning_mode IS NULL OR learning_intent = ''),
 ADD CONSTRAINT completed_onboarding_step CHECK (NOT onboarding_completed OR onboarding_step = 3);
UPDATE learner_profiles SET onboarding_step=3, onboarding_completed=true;
