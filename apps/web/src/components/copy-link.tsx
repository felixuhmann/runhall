import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export const copyPath = (path: string) =>
  navigator.clipboard.writeText(location.origin + path).then(() => toast.success("Link copied."));

export const CopyLink = ({ path }: { path: string }) => (
  <Button
    variant="ghost"
    size="icon-sm"
    aria-label="Copy link"
    title="Copy link"
    onClick={() => void copyPath(path)}
  >
    <Link2 aria-hidden />
  </Button>
);
