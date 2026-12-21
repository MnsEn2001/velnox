import CenterWorkspace from "./center-workspace.jsx";
import "./center.css";

export default function Page() {
  const managementOrigin = process.env.NEXT_PUBLIC_VELNOX_CENTER_MANAGEMENT === "1"
    ? process.env.NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN || "" : "";
  return <CenterWorkspace managementOrigin={managementOrigin} catalogOrigin={process.env.NEXT_PUBLIC_VELNOX_API_ORIGIN || ""}/>;
}
