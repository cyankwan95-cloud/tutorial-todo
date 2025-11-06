import { SignUpForm } from "@/components/sign-up-form";

export default function Page() {
  return (
    <div className="flex min-h-[calc(100dvh-4rem)] w-full items-center justify-center p-0 -mt-8 -mb-5">
      <div className="w-full max-w-sm">
        <SignUpForm />
      </div>
    </div>
  );
}
