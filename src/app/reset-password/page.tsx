import { LearningStory } from "@/components/onboarding/learning-story";
import { PasswordResetForm } from "@/components/password-reset-form";
export default function ResetPassword() {
  return (
    <main id="main" className="stage auth-stage">
      <LearningStory />
      <PasswordResetForm />
    </main>
  );
}