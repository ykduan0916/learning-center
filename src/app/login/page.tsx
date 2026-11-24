import { AuthForm } from "@/components/auth-form";
import { LearningStory } from "@/components/onboarding/learning-story";
export default function Login() {
  return (
    <main id="main" className="stage auth-stage">
      <LearningStory />
      <AuthForm />
    </main>
  );
}
