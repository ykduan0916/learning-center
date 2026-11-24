import { RegistrationForm } from "@/components/registration-form";
import { LearningStory } from "@/components/onboarding/learning-story";
export default function Register() {
  return (
    <main id="main" className="stage auth-stage">
      <LearningStory />
      <RegistrationForm />
    </main>
  );
}
