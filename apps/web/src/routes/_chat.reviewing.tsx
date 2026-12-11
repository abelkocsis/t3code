import { createFileRoute } from "@tanstack/react-router";

import { ReviewingPage } from "../components/reviewing/ReviewingPage";

export const Route = createFileRoute("/_chat/reviewing")({
  component: ReviewingPage,
});
