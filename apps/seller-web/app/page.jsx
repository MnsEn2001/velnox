import SellerWorkspace from "./seller-workspace.jsx";
export default function Page() {
  return <SellerWorkspace enabled={process.env.NEXT_PUBLIC_VELNOX_SELLER_MANAGEMENT === "1"}
    inquiriesEnabled={process.env.NEXT_PUBLIC_VELNOX_SELLER_INQUIRIES === "1"}
    ordersEnabled={process.env.NEXT_PUBLIC_VELNOX_SELLER_ORDERS === "1"}
    managementOrigin={process.env.NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN || ""}
    catalogOrigin={process.env.NEXT_PUBLIC_VELNOX_API_ORIGIN || ""} />;
}
