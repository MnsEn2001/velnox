import Management from "@velnox/portal-ui/management";
export default function Page() {
  return <Management surface="seller" managementOrigin={process.env.NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN || ""} catalogOrigin={process.env.NEXT_PUBLIC_VELNOX_API_ORIGIN || ""} />;
}
