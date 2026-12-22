import { createFileRoute } from "@tanstack/react-router";

import { IncidentsPage } from "../components/incidents/IncidentsPage";

export const Route = createFileRoute("/_chat/incidents")({
  component: IncidentsPage,
});
