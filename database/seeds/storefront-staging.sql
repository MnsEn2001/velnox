-- Synthetic Velnox storefront only: never run against a production database.
-- The wrapper explicitly restricts this file to the verified staging endpoint or disposable loopback.
INSERT INTO users (id, email, display_name, status)
VALUES ('00000000-0000-4000-8000-000000005001', 'velshop-studio@demo.invalid', 'VelShop Studio (Demo)', 'suspended')
ON CONFLICT DO NOTHING;

INSERT INTO stores (id, owner_id, name, status, description)
VALUES ('00000000-0000-4000-8000-000000005002', '00000000-0000-4000-8000-000000005001', 'VelShop Studio (Demo)', 'approved', 'ร้านตัวอย่างบนสภาพแวดล้อมทดสอบ ไม่เปิดขายจริง')
ON CONFLICT DO NOTHING;

INSERT INTO products (id, store_id, title, status, description, category)
SELECT p.id::uuid, '00000000-0000-4000-8000-000000005002', p.title, 'published',
       'สินค้าตัวอย่างสำหรับทดลอง VelShop ไม่ใช่สินค้าที่เปิดขายจริง', p.category
  FROM (VALUES
    ('00000000-0000-4000-8000-000000005101','Metro Carry กระเป๋าสะพาย','fashion'),
    ('00000000-0000-4000-8000-000000005102','Sound Loop หูฟังไร้สาย','tech'),
    ('00000000-0000-4000-8000-000000005103','Everyday Tumbler แก้วเก็บอุณหภูมิ','home'),
    ('00000000-0000-4000-8000-000000005104','Glow Desk โคมไฟตั้งโต๊ะ','home'),
    ('00000000-0000-4000-8000-000000005105','Day Run รองเท้าผ้าใบ','fashion'),
    ('00000000-0000-4000-8000-000000005106','Kind Daily เจลล้างหน้า','beauty')
  ) AS p(id,title,category)
ON CONFLICT DO NOTHING;

INSERT INTO variants (id, product_id, sku, price_satang, stock, reserved)
SELECT v.id::uuid, v.product_id::uuid, v.sku, v.price_satang, v.stock, 0
  FROM (VALUES
    ('00000000-0000-4000-8000-000000005201','00000000-0000-4000-8000-000000005101','DEMO-BAG',45900,8),
    ('00000000-0000-4000-8000-000000005202','00000000-0000-4000-8000-000000005102','DEMO-AUDIO',89900,4),
    ('00000000-0000-4000-8000-000000005203','00000000-0000-4000-8000-000000005103','DEMO-MUG',32900,10),
    ('00000000-0000-4000-8000-000000005204','00000000-0000-4000-8000-000000005104','DEMO-LAMP',64900,2),
    ('00000000-0000-4000-8000-000000005205','00000000-0000-4000-8000-000000005105','DEMO-SHOES',119000,6),
    ('00000000-0000-4000-8000-000000005206','00000000-0000-4000-8000-000000005106','DEMO-CARE',24900,9)
  ) AS v(id,product_id,sku,price_satang,stock)
ON CONFLICT DO NOTHING;
