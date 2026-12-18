export const PRESETS = [
  {
    presetId: 'jakarta-fnb-loop',
    title: 'Jakarta F&B Supply Chain Ring ($3,700 -> $150 Net)',
    description: 'Four recurring Jakarta food & beverage SMEs owe each other in a closed loop. NetClear cancels 95.95% of gross debt and settles only $150 net.',
    invoices: [
      { id: 'INV-101', from: 'PT Kopi Nusantara', to: 'CV Distribusi Jaya', amountCents: 100000, memo: 'Roasted bean batch #42' },
      { id: 'INV-102', from: 'CV Distribusi Jaya', to: 'UD Kemasan Prima', amountCents: 95000, memo: 'Food-grade pouches' },
      { id: 'INV-103', from: 'UD Kemasan Prima', to: 'PT Ekspedisi Kilat', amountCents: 90000, memo: 'Jabodetabek fleet freight' },
      { id: 'INV-104', from: 'PT Ekspedisi Kilat', to: 'PT Kopi Nusantara', amountCents: 85000, memo: 'Cold-storage depot lease' }
    ]
  },
  {
    presetId: 'bandung-textile-zero-cash',
    title: 'Bandung Textile Pure Zero-Cash Loop ($2,400 -> $0 Net)',
    description: 'Three textile workshops owe each other identical $800 balances. NetClear cancels 100% of gross debt with zero net cash movement.',
    invoices: [
      { id: 'INV-201', from: 'Surya Yarn Mill', to: 'Bandung Dye Works', amountCents: 80000, memo: 'Cotton yarn lot 19' },
      { id: 'INV-202', from: 'Bandung Dye Works', to: 'Garment Atelier Co', amountCents: 80000, memo: 'Indigo dye finishing' },
      { id: 'INV-203', from: 'Garment Atelier Co', to: 'Surya Yarn Mill', amountCents: 80000, memo: 'Surplus fabric return credit' }
    ]
  },
  {
    presetId: 'sea-cross-border-freight',
    title: 'SEA Cross-Border Freight Ring ($8,500 -> $500 Net)',
    description: 'Jakarta, Singapore, and Penang freight & customs partners clear $8,500 in cross-border payables moving only $500 net.',
    invoices: [
      { id: 'INV-301', from: 'Jakarta Port Freight', to: 'SG Marine Forwarding', amountCents: 300000, memo: 'Container slot JKT-SIN' },
      { id: 'INV-302', from: 'SG Marine Forwarding', to: 'Penang Cold Logistics', amountCents: 280000, memo: 'Reefer transit leg' },
      { id: 'INV-303', from: 'Penang Cold Logistics', to: 'Jakarta Port Freight', amountCents: 270000, memo: 'Return backhaul charter' }
    ]
  }
];
