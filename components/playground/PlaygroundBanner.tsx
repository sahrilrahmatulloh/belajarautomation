import { FlaskConical } from "lucide-react";

import FeatureBanner from "@/components/common/FeatureBanner";

export default function PlaygroundBanner() {
  return (
    <FeatureBanner
      icon={<FlaskConical />}
      title="QA Automation Playground"
      description={[
        "Tempat bermain game mengetik kode untuk melatih kefasihan sintaks dan membangun kebiasaan berlatih.",
        "Kuis Modul dan side quest kini ada di dalam modul course.",
      ]}
    />
  );
}
