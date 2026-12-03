import { initials } from "@/lib/format";

export function Avatar({ name, url, size }: { name: string; url?: string | null; size?: "lg" }) {
  return (
    <span className={`avatar${size === "lg" ? " avatar-lg" : ""}`} aria-hidden="true">
      {url ? <img src={url} alt="" /> : initials(name)}
    </span>
  );
}
