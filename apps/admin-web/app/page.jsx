import Management from "@velnox/portal-ui/management";
import "./center.css";

function CenterIcon({ kind }) {
  const lines = {
    shield: "M12 22l6-4a6 6 0 0 0 3-5V6l-9-4-9 4v7a6 6 0 0 0 3 5zM9 12l2 2 4-4",
    dashboard: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    queue: "M9 5h12M9 12h12M9 19h12M3 5h2M3 12h2M3 19h2",
    book: "M3 4h6a3 3 0 0 1 3 3v13a4 4 0 0 0-4-4H3zM21 4h-6a3 3 0 0 0-3 3v13a4 4 0 0 1 4-4h5z",
    arrow: "M5 12h14m-5-5 5 5-5 5",
  };
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={lines[kind]} /></svg>;
}

export default function Page() {
  const managementOrigin = process.env.NEXT_PUBLIC_VELNOX_CENTER_MANAGEMENT === "1"
    ? process.env.NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN || "" : "";
  return <div className="vc-shell">
    <a className="vc-skip" href="#review">ข้ามไปยังพื้นที่ทำงาน</a>
    <aside className="vc-sidebar">
      <a className="vc-brand" href="#overview"><span><CenterIcon kind="shield"/></span><span><strong>VelCenter</strong><small>VELNOX WORKPLACE</small></span></a>
      <nav aria-label="เมนู VelCenter">
        <span className="vc-nav-label">พื้นที่ทำงาน</span>
        <a href="#overview"><CenterIcon kind="dashboard"/> ภาพรวม</a>
        <a href="#review"><CenterIcon kind="queue"/> ตรวจสอบร้านค้าและสินค้า</a>
        <a href="#guide"><CenterIcon kind="book"/> คู่มือการตรวจ</a>
      </nav>
      <p className="vc-sidebar-note">พื้นที่สำหรับทีมบริษัท</p>
    </aside>
    <div className="vc-content">
      <header className="vc-overview" id="overview" tabIndex={-1}>
        <div><p className="vc-kicker">หลังบ้านบริษัท</p><h2>ภาพรวมการตรวจสินค้า</h2>
        <p>ตรวจคำขอเปิดร้าน ตรวจข้อมูล ราคา และสต็อกก่อนเผยแพร่สินค้าไปยัง VelShop</p></div>
        <a href="#review" className="vc-link-action">ไปที่พื้นที่ตรวจสอบ <CenterIcon kind="arrow"/></a>
      </header>
      <section className="vc-workbench" id="review" aria-label="พื้นที่ตรวจสอบร้านค้าและสินค้า" tabIndex={-1}>
        <Management surface="admin" managementOrigin={managementOrigin} catalogOrigin={process.env.NEXT_PUBLIC_VELNOX_API_ORIGIN || ""}/>
      </section>
      <section className="vc-guide" id="guide" aria-labelledby="guide-title" tabIndex={-1}>
        <p className="vc-kicker">คู่มือการตรวจ</p><h2 id="guide-title">ก่อนเผยแพร่สินค้า</h2>
        <p>ตรวจคำขอเปิดร้านแยกจากการอนุมัติสินค้า ผู้ตรวจร้านต้องยืนยัน MFA และบันทึกเหตุผลทุกครั้ง</p>
        <ol>
          <li><strong>เปิดสินค้าจากคิว</strong><span>ตรวจชื่อ หมวดหมู่ รายละเอียด ราคา และจำนวนคงเหลือ</span></li>
          <li><strong>บันทึกเหตุผล</strong><span>ระบุสิ่งที่ตรวจแล้ว หรือสิ่งที่ผู้ขายต้องแก้ไข</span></li>
          <li><strong>อนุมัติหรือส่งกลับ</strong><span>สินค้าออกสู่หน้าร้านเมื่ออนุมัติเท่านั้น รายการที่ส่งกลับจะเป็นฉบับร่าง</span></li>
        </ol>
      </section>
    </div>
  </div>;
}
