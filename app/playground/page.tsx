import { permanentRedirect } from "next/navigation";

// Playground berganti nama menjadi MeowType (PRD FR-04 B v2.72). Alamat latihan lama
// /playground/<id> tetap dialihkan ke course oleh app/playground/[slug].
export default function Page() {
  permanentRedirect("/meowtype");
}
