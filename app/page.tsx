import { Casebook } from "./Casebook";
import { chatGPTSignInPath } from "./chatgpt-auth";

export default function Home() {
  return <Casebook signInUrl={chatGPTSignInPath("/")} />;
}
