import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class DukkanAuthService {
  DukkanAuthService({Dio? dio, FlutterSecureStorage? storage})
      : _dio = dio ?? Dio(BaseOptions(connectTimeout: const Duration(seconds: 12), receiveTimeout: const Duration(seconds: 20))),
        _storage = storage ?? const FlutterSecureStorage();

  final Dio _dio;
  final FlutterSecureStorage _storage;

  Future<Map<String, dynamic>> login({
    required String baseUrl,
    required String tenantId,
    required String username,
    required String password,
  }) async {
    final uri = baseUrl.trim().replaceFirst(RegExp(r'/+$'), '');
    if (!uri.startsWith('https://') && !uri.startsWith('http://localhost')) {
      throw StateError('استخدم عنوان خادم آمن يبدأ بـ https://. يسمح بـ http://localhost للتجربة المحلية فقط.');
    }
    final response = await _dio.post('$uri/api/v1/auth/login', data: {
      'tenantId': tenantId.trim(),
      'username': username.trim(),
      'password': password,
    });
    final data = Map<String, dynamic>.from(response.data as Map);
    final user = Map<String, dynamic>.from(data['user'] as Map);
    final token = data['accessToken'] as String?;
    final grant = data['offlineGrant'] as String?;
    if (token == null || grant == null) {
      throw StateError('الخادم لم يصدر جلسة وتصريحًا للعمل دون إنترنت. راجع إعداد OFFLINE_GRANT_SECRET.');
    }
    await _storage.write(key: 'dukkan_base_url', value: uri);
    await _storage.write(key: 'dukkan_tenant_id', value: tenantId.trim());
    await _storage.write(key: 'dukkan_access_token', value: token);
    await _storage.write(key: 'dukkan_offline_grant', value: grant);
    await _storage.write(key: 'dukkan_user_id', value: user['userId']?.toString() ?? '');
    await _storage.write(key: 'dukkan_user_name', value: user['displayName']?.toString() ?? username);
    await _storage.write(key: 'dukkan_permissions', value: (user['permissions'] as List? ?? []).join(','));
    await _storage.write(key: 'dukkan_roles', value: (user['roleCodes'] as List? ?? []).join(','));
    await _storage.write(key: 'dukkan_tax_rate', value: (data['settings']?['default_tax_rate'] ?? 0).toString());
    return user;
  }

  Future<Map<String, String?>> savedCredentials() async => {
    'baseUrl': await _storage.read(key: 'dukkan_base_url'),
    'tenantId': await _storage.read(key: 'dukkan_tenant_id'),
    'accessToken': await _storage.read(key: 'dukkan_access_token'),
    'offlineGrant': await _storage.read(key: 'dukkan_offline_grant'),
    'userName': await _storage.read(key: 'dukkan_user_name'),
    'permissions': await _storage.read(key: 'dukkan_permissions'),
    'roles': await _storage.read(key: 'dukkan_roles'),
    'taxRate': await _storage.read(key: 'dukkan_tax_rate'),
    'deviceId': await _storage.read(key: 'dukkan_device_id'),
    'deviceToken': await _storage.read(key: 'dukkan_device_token'),
    'branchId': await _storage.read(key: 'dukkan_branch_id'),
  };

  Future<Map<String, String?>> enrollDevice({required String branchId, required String name}) async {
    final saved = await savedCredentials();
    final baseUrl = saved['baseUrl'];
    final accessToken = saved['accessToken'];
    if (baseUrl == null || accessToken == null) throw StateError('سجّل الدخول أولًا قبل تسجيل الجهاز.');
    final response = await _dio.post('$baseUrl/api/v1/devices/enroll',
      data: {'branchId':branchId,'name':name},
      options: Options(headers: {'Authorization':'Bearer $accessToken'}));
    final data = Map<String,dynamic>.from(response.data as Map);
    await _storage.write(key:'dukkan_device_id',value:data['id'].toString());
    await _storage.write(key:'dukkan_device_token',value:data['deviceToken'].toString());
    await _storage.write(key:'dukkan_branch_id',value:branchId);
    return {'deviceId':data['id'].toString(),'deviceToken':data['deviceToken'].toString(),'message':data['message']?.toString()};
  }

  Future<List<Map<String,dynamic>>> getBranches() async {
    final saved=await savedCredentials();
    final response=await _dio.get('${saved['baseUrl']}/api/v1/branches',options:Options(headers:{'Authorization':'Bearer ${saved['accessToken']}'}));
    return (response.data as List).cast<Map>().map((e)=>Map<String,dynamic>.from(e)).toList();
  }

  Future<Response<dynamic>> apiGet(String path,{Map<String,dynamic>? query}) async {
    final saved=await savedCredentials();
    final token=saved['accessToken'];
    if(token==null) throw StateError('انتهت جلسة الدخول. سجل الدخول مجددًا.');
    return _dio.get('${saved['baseUrl']}/api/v1/$path',queryParameters:query,options:Options(headers:{'Authorization':'Bearer $token'}));
  }

  Future<Response<dynamic>> apiPost(String path,{Object? data}) async {
    final saved=await savedCredentials(); final token=saved['accessToken'];
    if(token==null) throw StateError('انتهت جلسة الدخول. سجل الدخول مجددًا.');
    return _dio.post('${saved['baseUrl']}/api/v1/$path',data:data,options:Options(headers:{'Authorization':'Bearer $token'}));
  }

  Future<Response<dynamic>> apiPatch(String path,{Object? data}) async {
    final saved=await savedCredentials(); final token=saved['accessToken'];
    if(token==null) throw StateError('انتهت جلسة الدخول. سجل الدخول مجددًا.');
    return _dio.patch('${saved['baseUrl']}/api/v1/$path',data:data,options:Options(headers:{'Authorization':'Bearer $token'}));
  }

  Future<Response<dynamic>> apiDelete(String path) async {
    final saved=await savedCredentials(); final token=saved['accessToken'];
    if(token==null) throw StateError('انتهت جلسة الدخول. سجل الدخول مجددًا.');
    return _dio.delete('${saved['baseUrl']}/api/v1/$path',options:Options(headers:{'Authorization':'Bearer $token'}));
  }

  Future<void> saveTaxRate(double rate) async => _storage.write(key:'dukkan_tax_rate',value:rate.toString());

  Future<String> offlineGrant() async => (await _storage.read(key: 'dukkan_offline_grant')) ?? '';

  Future<bool> hasPermission(String permission) async {
    final raw = await _storage.read(key: 'dukkan_permissions');
    return (raw ?? '').split(',').contains(permission);
  }

  Future<double> configuredTaxRate() async => double.tryParse((await _storage.read(key: 'dukkan_tax_rate')) ?? '0') ?? 0;

  Future<void> logout() async {
    final values = await savedCredentials();
    final token = values['accessToken'];
    final baseUrl = values['baseUrl'];
    if (token != null && baseUrl != null) {
      try {
        await _dio.post('$baseUrl/api/v1/auth/logout', options: Options(headers: {'Authorization': 'Bearer $token'}));
      } on DioException {
        // Clear the local credentials even if the server cannot be reached.
      }
    }
    for (final key in [
      'dukkan_access_token', 'dukkan_offline_grant', 'dukkan_user_id', 'dukkan_user_name', 'dukkan_permissions', 'dukkan_roles', 'dukkan_tax_rate', 'dukkan_device_id', 'dukkan_device_token', 'dukkan_branch_id',
    ]) {
      await _storage.delete(key: key);
    }
  }
}
