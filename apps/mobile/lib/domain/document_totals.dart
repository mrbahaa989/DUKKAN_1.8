class DocumentTotals {
  const DocumentTotals({required this.subtotal, required this.discount, required this.taxable, required this.taxRate, required this.tax, required this.total});

  final double subtotal;
  final double discount;
  final double taxable;
  final double taxRate;
  final double tax;
  final double total;

  static double _roundMoney(double value) => double.parse(value.toStringAsFixed(2));

  factory DocumentTotals.calculate({required double subtotal, required double discount, required double taxRate}) {
    if (!subtotal.isFinite || !discount.isFinite || !taxRate.isFinite || subtotal < 0 || discount < 0 || discount > subtotal || taxRate < 0 || taxRate > 100) {
      throw ArgumentError('راجع قيمة الأصناف والخصم ونسبة الضريبة.');
    }
    final taxable = _roundMoney(subtotal - discount);
    final tax = _roundMoney(taxable * taxRate / 100);
    return DocumentTotals(
      subtotal: _roundMoney(subtotal),
      discount: _roundMoney(discount),
      taxable: taxable,
      taxRate: taxRate,
      tax: tax,
      total: _roundMoney(taxable + tax),
    );
  }
}
