import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/(app)/u/$username/")({
  component: RouteComponent,
});

function RouteComponent() {
  const { username } = Route.useParams();
  return <div>Hello "/(app)/u/{username}/"!</div>;
}
