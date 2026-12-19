import 'package:flutter_test/flutter_test.dart';
import 'package:dukkan_mobile/domain/document_totals.dart';

void main() {
  group('DocumentTotals', () {
    test('allocates discount before calculating VAT and rounds to two decimals', () {
      final totals = DocumentTotals.calculate(subtotal: 100, discount: 10, taxRate: 14);
      expect(totals.taxable, 90);
      expect(totals.tax, 12.60);
      expect(totals.total, 102.60);
    });

    test('supports zero-rate and fully discounted documents', () {
      final zeroRate = DocumentTotals.calculate(subtotal: 25.50, discount: 0, taxRate: 0);
      expect(zeroRate.tax, 0);
      expect(zeroRate.total, 25.50);
      final fullyDiscounted = DocumentTotals.calculate(subtotal: 25.50, discount: 25.50, taxRate: 14);
      expect(fullyDiscounted.tax, 0);
      expect(fullyDiscounted.total, 0);
    });

    test('rejects discounts above subtotal and invalid rates', () {
      expect(() => DocumentTotals.calculate(subtotal: 10, discount: 11, taxRate: 14), throwsArgumentError);
      expect(() => DocumentTotals.calculate(subtotal: 10, discount: 0, taxRate: 101), throwsArgumentError);
    });
  });
}
