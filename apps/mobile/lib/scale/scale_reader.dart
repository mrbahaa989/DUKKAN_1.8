import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

class ScaleReading {
  const ScaleReading({required this.weightKg, required this.stable, required this.source});
  final double weightKg;
  final bool stable;
  final String source;
}

class ScaleReader {
  static Future<ScaleReading> readTcp({
    required String host,
    required int port,
    Duration timeout = const Duration(seconds: 3),
  }) async {
    final socket = await Socket.connect(host, port, timeout: timeout);
    try {
      final bytes = BytesBuilder(copy: false);
      final completer = Completer<String>();
      socket.listen(
        (chunk) {
          bytes.add(chunk);
          final payload = utf8.decode(bytes.toBytes(), allowMalformed: true).trim();
          if (payload.isNotEmpty && !completer.isCompleted) completer.complete(payload);
        },
        onError: (Object error) {
          if (!completer.isCompleted) completer.completeError(error);
        },
        onDone: () {
          if (!completer.isCompleted) {
            final payload = utf8.decode(bytes.toBytes(), allowMalformed: true).trim();
            if (payload.isEmpty) completer.completeError(const FormatException('الميزان أغلق الاتصال دون إرسال وزن.'));
            else completer.complete(payload);
          }
        },
        cancelOnError: true,
      );
      final payload = await completer.future.timeout(timeout);
      final parsed = parseWeight(payload);
      if (parsed == null) throw FormatException('صيغة وزن الميزان غير معروفة: $payload');
      return ScaleReading(weightKg: parsed.weightKg, stable: parsed.stable, source: 'tcp');
    } finally {
      await socket.close();
    }
  }

  static _ParsedWeight? parseWeight(String payload) {
    final text = payload.replaceAll(',', '.').replaceAll(RegExp(r'[^\d.+-]'), ' ');
    final match = RegExp(r'([+-]?\d+(?:\.\d+)?)').firstMatch(text);
    if (match == null) return null;
    var value = double.tryParse(match.group(1)!);
    if (value == null || value < 0) return null;
    final upper = payload.toUpperCase();
    if (RegExp(r'\bGRAM\b|\bG\b').hasMatch(upper)) value /= 1000;
    final stable = !RegExp(r'(UNSTABLE|MOTION|~|\bUS\b)', caseSensitive: false).hasMatch(payload);
    return _ParsedWeight(weightKg: value, stable: stable);
  }
}

class _ParsedWeight {
  const _ParsedWeight({required this.weightKg, required this.stable});
  final double weightKg;
  final bool stable;
}
