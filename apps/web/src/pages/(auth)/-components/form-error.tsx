import { Alert, AlertDescription } from "@/components/ui/alert";

export function FormError({ message }: { message: string | undefined }) {
  if (!message) return null;

  return (
    <Alert variant="destructive" className="border-destructive/50 bg-destructive/10 text-center">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
