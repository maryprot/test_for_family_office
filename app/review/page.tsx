import type { Metadata } from "next";
import { Casebook } from "../Casebook";
import { chatGPTSignInPath } from "../chatgpt-auth";
import { SITE_TITLE } from "../site-title";

export const metadata: Metadata = {
  title: `${SITE_TITLE} — режим рецензента`,
};

export default function ReviewPage() {
  return <Casebook reviewOnly signInUrl={chatGPTSignInPath("/review")} />;
}
