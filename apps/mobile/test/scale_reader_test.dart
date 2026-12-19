import 'package:flutter_test/flutter_test.dart';
import 'package:dukkan_mobile/scale/scale_reader.dart';

void main() {
  test('parse stable kilograms and unstable motion values', () {
    final kilograms = ScaleReader.parseWeight('ST,GS,+1.234 kg');
    expect(kilograms, isNotNull);
    expect(kilograms!.weightKg, closeTo(1.234, 0.000001));
    expect(kilograms.stable, isTrue);

    final unstable = ScaleReader.parseWeight('US,GS,0.500 kg');
    expect(unstable, isNotNull);
    expect(unstable!.weightKg, closeTo(0.5, 0.000001));
    expect(unstable.stable, isFalse);
  });

  test('parse grams and reject malformed payload', () {
    final grams = ScaleReader.parseWeight('ST 1250 g');
    expect(grams, isNotNull);
    expect(grams!.weightKg, closeTo(1.25, 0.000001));
    expect(ScaleReader.parseWeight('no weight'), isNull);
  });
}
