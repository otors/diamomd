import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/a/$")({
  component: RouteComponent,
});

function RouteComponent() {
  const { _splat } = Route.useParams();
  return <div>Hello "/(app)/a/{_splat}"!</div>;
}
