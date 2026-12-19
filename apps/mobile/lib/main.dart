import 'dart:async';
import 'dart:io';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show OrderingTerm;
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:uuid/uuid.dart';
import 'auth/auth_service.dart';
import 'data/local_db.dart';
import 'sync/sync_service.dart';
import 'scale/scale_reader.dart';
import 'ui/app_ui.dart';
import 'domain/document_totals.dart';

const _brand = Color(0xff176b55);
const _uuid = Uuid();

void main() => runApp(const DukkanApp());

class DukkanApp extends StatelessWidget {
  const DukkanApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'دكان ERP', debugShowCheckedModeBanner: false, locale: const Locale('ar'),
    supportedLocales: const [Locale('ar'), Locale('en')],
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    theme: DukkanUi.theme(),
    home: const AuthGate(),
  );
}

class AuthGate extends StatefulWidget { const AuthGate({super.key}); @override State<AuthGate> createState()=>_AuthGateState(); }
class _AuthGateState extends State<AuthGate> {
  final _auth=DukkanAuthService();
  final _db=DukkanDatabase();
  bool _checking=true; String? _userName;
  @override void initState(){super.initState();_restore();}
  Future<void> _restore() async { final saved=await _auth.savedCredentials(); if(!mounted)return; setState(()=>_userName=saved['accessToken']==null?null:saved['userName']??'المستخدم'); setState(()=>_checking=false); }
  void _signedIn(String name){setState(()=>_userName=name);}
  Future<void> _signedOut() async {await _auth.logout();if(mounted)setState(()=>_userName=null);}
  @override Widget build(BuildContext context){
    if(_checking)return const Scaffold(body:Center(child:CircularProgressIndicator()));
    return Directionality(textDirection:TextDirection.rtl,child:_userName==null?LoginScreen(auth:_auth,onSignedIn:_signedIn):HomeScreen(auth:_auth,db:_db,userName:_userName!,onSignOut:_signedOut));
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key,required this.auth,required this.onSignedIn});
  final DukkanAuthService auth; final ValueChanged<String> onSignedIn;
  @override State<LoginScreen> createState()=>_LoginScreenState();
}
class _LoginScreenState extends State<LoginScreen>{
  final _form=GlobalKey<FormState>(); final _base=TextEditingController(text:'https://');final _tenant=TextEditingController();final _username=TextEditingController();final _password=TextEditingController();
  bool _loading=false,_hide=true;String? _error;
  @override void dispose(){_base.dispose();_tenant.dispose();_username.dispose();_password.dispose();super.dispose();}
  String? _required(String? v)=>v==null||v.trim().isEmpty?'هذا الحقل مطلوب.':null;
  Future<void> _login() async {if(!_form.currentState!.validate())return;setState(()=>_loading=true);try{final user=await widget.auth.login(baseUrl:_base.text,tenantId:_tenant.text,username:_username.text,password:_password.text);widget.onSignedIn(user['displayName']?.toString()??_username.text.trim());}on DioException catch(e){final data=e.response?.data;setState(()=>_error=data is Map?data['message']?.toString()??'تعذر الاتصال بالخادم.':'تعذر الاتصال بالخادم. تحقق من العنوان والإنترنت.');}catch(e){setState(()=>_error=e.toString().replaceFirst('Bad state: ',''));}finally{if(mounted)setState(()=>_loading=false);}}
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Color(0xffedf7f4), Color(0xfff7faf9)],
          ),
        ),
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(24, 28, 24, 24),
                  child: Form(
                    key: _form,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Container(
                          width: 72,
                          height: 72,
                          decoration: const BoxDecoration(color: Color(0xffdff3f0), shape: BoxShape.circle),
                          child: const Icon(Icons.storefront, size: 38, color: _brand),
                        ),
                        const SizedBox(height: 14),
                        const Text('دكان ERP', style: TextStyle(fontSize: 30, fontWeight: FontWeight.w900), textAlign: TextAlign.center),
                        const SizedBox(height: 4),
                        const Text('نظام إدارة المحل والمخازن والمبيعات', textAlign: TextAlign.center),
                        const SizedBox(height: 24),
                        TextFormField(
                          controller: _base,
                          decoration: const InputDecoration(labelText: 'عنوان الخادم', hintText: 'https://erp.example.com', prefixIcon: Icon(Icons.link)),
                          validator: _required,
                          keyboardType: TextInputType.url,
                          textInputAction: TextInputAction.next,
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _tenant,
                          decoration: const InputDecoration(labelText: 'معرّف الشركة', prefixIcon: Icon(Icons.business)),
                          validator: _required,
                          textInputAction: TextInputAction.next,
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _username,
                          decoration: const InputDecoration(labelText: 'اسم المستخدم', prefixIcon: Icon(Icons.person)),
                          validator: _required,
                          textInputAction: TextInputAction.next,
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _password,
                          obscureText: _hide,
                          decoration: InputDecoration(
                            labelText: 'كلمة المرور',
                            prefixIcon: const Icon(Icons.lock),
                            suffixIcon: IconButton(
                              onPressed: () => setState(() => _hide = !_hide),
                              tooltip: _hide ? 'إظهار كلمة المرور' : 'إخفاء كلمة المرور',
                              icon: Icon(_hide ? Icons.visibility : Icons.visibility_off),
                            ),
                          ),
                          validator: _required,
                          onFieldSubmitted: (_) => _login(),
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 12),
                          DukkanStatusBanner(message: _error!, icon: Icons.error_outline, kind: DukkanStatusKind.error),
                        ],
                        const SizedBox(height: 20),
                        SizedBox(
                          height: 52,
                          child: FilledButton(
                            onPressed: _loading ? null : _login,
                            child: _loading
                                ? const SizedBox(height: 22, width: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                                : const Text('تسجيل الدخول'),
                          ),
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'بعد الدخول سجّل هذا الجهاز في الفرع. يمكن حفظ المبيعات والمشتريات على الجهاز ثم مزامنتها عند عودة الإنترنت.',
                          style: TextStyle(color: Colors.grey, fontSize: 12),
                          textAlign: TextAlign.center,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key,required this.auth,required this.db,required this.userName,required this.onSignOut});
  final DukkanAuthService auth;final DukkanDatabase db;final String userName;final Future<void> Function() onSignOut;
  @override State<HomeScreen> createState()=>_HomeScreenState();
}
class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver{
  int _index=0;bool _syncing=false;String? _syncMessage;
  StreamSubscription? _outboxSubscription;
  StreamSubscription<List<ConnectivityResult>>? _connectivitySubscription;
  Timer? _autoSyncDebounce;
  Set<String> _pendingEventIds={};
  bool _autoSyncRequested=false;
  @override void initState(){
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _outboxSubscription=(widget.db.select(widget.db.outboxEvents)..where((t)=>t.state.equals('pending'))).watch().listen((events){
      final next=events.map((event)=>event.eventId).toSet();
      if(next.difference(_pendingEventIds).isNotEmpty)_scheduleAutoSync();
      _pendingEventIds=next;
    });
    _connectivitySubscription=Connectivity().onConnectivityChanged.listen((results){
      if(!results.contains(ConnectivityResult.none))_scheduleAutoSync();
    });
    WidgetsBinding.instance.addPostFrameCallback((_){if(mounted)_sync(quiet:true);});
  }
  @override void dispose(){
    WidgetsBinding.instance.removeObserver(this);
    _autoSyncDebounce?.cancel();
    _outboxSubscription?.cancel();
    _connectivitySubscription?.cancel();
    super.dispose();
  }
  @override void didChangeAppLifecycleState(AppLifecycleState state){
    if(state==AppLifecycleState.resumed)_scheduleAutoSync();
  }
  void _scheduleAutoSync(){
    if(_syncing){_autoSyncRequested=true;return;}
    _autoSyncDebounce?.cancel();
    _autoSyncDebounce=Timer(const Duration(milliseconds:500),(){if(mounted)_sync(quiet:true);});
  }
  Future<void> _sync({bool quiet=false}) async {
    if(_syncing){if(quiet)_autoSyncRequested=true;return;}
    if(!mounted)return;
    _syncing=true;
    setState(()=>_syncing=true);
    try{
      final saved=await widget.auth.savedCredentials();
      if(saved['deviceId']==null||saved['deviceToken']==null){
        _syncing=false;
        if(mounted)setState(()=>_syncing=false);
        if(!quiet&&mounted)await _setupDevice();
        return;
      }
      if(!mounted)return;
      final service=SyncService(widget.db,Dio(),baseUrl:saved['baseUrl']!,deviceId:saved['deviceId']!,deviceToken:saved['deviceToken']!);
      final result=await service.synchronize();
      if(mounted){
        if(!quiet||(result['sent'] as int? ?? 0)>0||result['reviewRequired']==true||result['online']==false||result['error']==true){
          setState(()=>_syncMessage=result['message']?.toString()??'انتهت المزامنة');
        }else if(result['online']==true&&result['reviewRequired']!=true){
          setState(()=>_syncMessage=null);
        }
      }
      if((result['sent'] as int? ?? 0)>=100&&result['reviewRequired']!=true)_scheduleAutoSync();
    }catch(e){if(mounted)setState(()=>_syncMessage=e.toString().replaceFirst('Exception: ',''));}
    finally{
      _syncing=false;
      if(mounted){
        setState(()=>_syncing=false);
        if(_autoSyncRequested){_autoSyncRequested=false;_scheduleAutoSync();}
      }
    }
  }
  Future<void> _setupDevice() async {
    try{
      final branches=await widget.auth.getBranches();
      if(branches.isEmpty)throw StateError('لا يوجد فرع نشط. أضف فرعًا أولًا من إدارة الفروع.');
      String branchId=branches.first['id'].toString();final name=TextEditingController(text:'جهاز نقطة البيع');
      final result=await showDialog<bool>(context:context,builder:(context)=>AlertDialog(title:const Text('تسجيل الجهاز'),content:Column(mainAxisSize:MainAxisSize.min,children:[DropdownButtonFormField<String>(value:branchId,decoration:const InputDecoration(labelText:'الفرع'),items:branches.map((b)=>DropdownMenuItem(value:b['id'].toString(),child:Text('${b['name']} (${b['code']})'))).toList(),onChanged:(v){if(v!=null)branchId=v;}),const SizedBox(height:12),TextField(controller:name,decoration:const InputDecoration(labelText:'اسم الجهاز'))]),actions:[TextButton(onPressed:()=>Navigator.pop(context,false),child:const Text('لاحقًا')),FilledButton(onPressed:()=>Navigator.pop(context,true),child:const Text('تسجيل الجهاز'))]));
      if(result!=true)return;
      await widget.auth.enrollDevice(branchId:branchId,name:name.text.trim());
      if(mounted){ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('تم تسجيل الجهاز وحفظ رمز المزامنة بشكل آمن.')));await _sync();}
    }catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString().replaceFirst('Bad state: ',''))));}
  }
  @override Widget build(BuildContext context){
    final pages=<Widget>[
      PosScreen(db:widget.db,auth:widget.auth,onSync:_sync),
      InventoryScreen(db:widget.db,auth:widget.auth,onSync:_sync),
      OperationsScreen(db:widget.db,auth:widget.auth),
      ReportsScreen(auth:widget.auth),
      ManagementScreen(auth:widget.auth,db:widget.db,onSetupDevice:_setupDevice,onSync:_sync),
    ];
    return Scaffold(appBar:AppBar(title:const Text('دكان ERP'),actions:[if(_syncing)const Padding(padding:EdgeInsets.all(14),child:SizedBox(width:20,height:20,child:CircularProgressIndicator(strokeWidth:2)))else IconButton(onPressed:_sync,icon:const Icon(Icons.sync),tooltip:'مزامنة البيانات'),PopupMenuButton<String>(onSelected:(v){if(v=='logout')widget.onSignOut();if(v=='device')_setupDevice();},itemBuilder:(_)=>const [PopupMenuItem(value:'device',child:Text('إعداد الجهاز والفرع')),PopupMenuItem(value:'logout',child:Text('تسجيل الخروج'))])]),
      body:Column(children:[
        if(_syncMessage!=null)DukkanStatusBanner(message:_syncMessage!,icon:Icons.sync,onClose:()=>setState(()=>_syncMessage=null),kind:_syncMessage!.contains('فشل')||_syncMessage!.contains('تعذر')||_syncMessage!.contains('مراجعة')?DukkanStatusKind.warning:DukkanStatusKind.info),
        Expanded(child:pages[_index]),
      ]),
      bottomNavigationBar:NavigationBar(selectedIndex:_index,onDestinationSelected:(v)=>setState(()=>_index=v),destinations:const [NavigationDestination(icon:Icon(Icons.point_of_sale),label:'البيع'),NavigationDestination(icon:Icon(Icons.inventory_2),label:'المخزون'),NavigationDestination(icon:Icon(Icons.swap_horiz),label:'العمليات'),NavigationDestination(icon:Icon(Icons.analytics),label:'التقارير'),NavigationDestination(icon:Icon(Icons.settings),label:'الإدارة')]),
    );
  }
}

class PosScreen extends StatefulWidget {const PosScreen({super.key,required this.db,required this.auth,required this.onSync});final DukkanDatabase db;final DukkanAuthService auth;final Future<void> Function() onSync;@override State<PosScreen> createState()=>_PosScreenState();}
class _PosScreenState extends State<PosScreen>{
  final Map<String,double> _cart={};final _search=TextEditingController();final _discount=TextEditingController(text:'0');final _paid=TextEditingController();final _customer=TextEditingController();String _payment='cash';bool _saving=false;double _taxRate=0;
  final _scaleHost=TextEditingController(text:'192.168.1.100');final _scalePort=TextEditingController(text:'4001');
  double? _scaleWeightKg;bool _scaleStable=false;bool _readingScale=false;
  @override void initState(){super.initState();widget.auth.configuredTaxRate().then((v){if(mounted)setState(()=>_taxRate=v);});}
  @override void dispose(){_search.dispose();_discount.dispose();_paid.dispose();_customer.dispose();_scaleHost.dispose();_scalePort.dispose();super.dispose();}
  double _subtotal(List<LocalProduct> products)=>_cart.entries.fold(0,(sum,e){final p=products.firstWhere((p)=>p.id==e.key);return sum+p.price*e.value;});
  Future<void> _checkout(List<LocalProduct> products) async {
    if(_cart.isEmpty){_message('أضف صنفًا واحدًا على الأقل.');return;}
    final subtotal=_subtotal(products),discount=double.tryParse(_discount.text)??0,rate=await widget.auth.configuredTaxRate();
    late final DocumentTotals totals;
    try { totals=DocumentTotals.calculate(subtotal:subtotal,discount:discount,taxRate:rate); }
    catch(e) { _message(e.toString().replaceFirst('Invalid argument(s): ','')); return; }
    final total=totals.total;
    final paid=_payment=='credit'?0.0:(double.tryParse(_paid.text.isEmpty?total.toString():_paid.text)??-1.0);
    final saved=await widget.auth.savedCredentials();if(saved['deviceId']==null){_message('سجل هذا الجهاز من زر الإعدادات قبل البيع.');return;}
    if(discount>subtotal||paid<0||paid>total){_message('راجع الخصم والمدفوع؛ لا يمكن أن يزيد أي منهما عن المسموح.');return;}
    setState(()=>_saving=true);
    try{
      final items=_cart.entries.map((e){final p=products.firstWhere((x)=>x.id==e.key);return {'productId':p.id,'quantity':e.value,'unitPrice':p.price};}).toList();
      await widget.db.recordOfflineSale(id:_uuid.v4(),deviceId:saved['deviceId']!,actorGrant:await widget.auth.offlineGrant(),items:items,total:total,paid:paid,discountAmount:discount,taxRate:rate,paymentMethod:_payment,customerId:_customer.text.trim().isEmpty?null:_customer.text.trim());
      setState(()=>_cart.clear());_discount.text='0';_paid.clear();_customer.clear();_message('تم حفظ الفاتورة محليًا. سيظهر أثرها على الخادم بعد المزامنة.');
    }catch(e){_message(e.toString().replaceFirst('Bad state: ',''));}finally{if(mounted)setState(()=>_saving=false);}
  }
  void _message(String s)=>ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(s)));
  Future<void> _configureScale() async {
    final host=_scaleHost.text.trim();
    final port=int.tryParse(_scalePort.text.trim())??0;
    if(host.isEmpty||port<1||port>65535){_message('أدخل عنوان و منفذ الميزان الصحيحين.');return;}
    setState(()=>_readingScale=true);
    try{
      final reading=await ScaleReader.readTcp(host:host,port:port);
      if(!mounted)return;
      setState(() {
        _scaleWeightKg=reading.weightKg;
        _scaleStable=reading.stable;
      });
      _message(reading.stable?'وزن مستقر: ${reading.weightKg.toStringAsFixed(3)} كجم':'تم قراءة الوزن لكنه غير مستقر.');
    }on SocketException catch(e){if(mounted)_message('تعذر الاتصال بالميزان: ${e.message}');}
    on TimeoutException catch(_){if(mounted)_message('انتهت مهلة قراءة الميزان.');}
    catch(e){if(mounted)_message('تعذر قراءة الميزان: ${e.toString()}');}
    finally{if(mounted)setState(()=>_readingScale=false);}
  }
  @override
  Widget build(BuildContext context) =>
      StreamBuilder<List<LocalProduct>>(
        stream: (widget.db.select(widget.db.localProducts)
              ..orderBy([(t) => OrderingTerm.asc(t.name)]))
            .watch(),
        builder: (context, snapshot) {
          final products = snapshot.data ?? [];
          final query = _search.text.trim().toLowerCase();
          final filtered = products
              .where((product) =>
                  query.isEmpty ||
                  product.name.toLowerCase().contains(query) ||
                  product.sku.toLowerCase().contains(query) ||
                  (product.barcode ?? '').contains(query))
              .toList();
          final subtotal = _subtotal(products);
          final discount = double.tryParse(_discount.text) ?? 0;
          final previewSubtotal =
              subtotal.isFinite && subtotal > 0 ? subtotal : 0.0;
          final previewDiscount = discount.isFinite
              ? discount.clamp(0.0, previewSubtotal).toDouble()
              : 0.0;
          final totals = DocumentTotals.calculate(
            subtotal: previewSubtotal,
            discount: previewDiscount,
            taxRate: _taxRate,
          );

          return LayoutBuilder(
            builder: (context, constraints) {
              final wide = constraints.maxWidth > 850;
              return Row(
                children: [
                  Expanded(
                    flex: wide ? 3 : 1,
                    child: Column(
                      children: [
                        Padding(
                          padding: const EdgeInsets.all(12),
                          child: TextField(
                            controller: _search,
                            onChanged: (_) => setState(() {}),
                            decoration: const InputDecoration(
                              prefixIcon: Icon(Icons.search),
                              labelText: 'ابحث بالاسم أو الكود أو الباركود',
                            ),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal:12),
                          child: Wrap(
                            spacing:8,
                            children:[
                              FilledButton.tonalIcon(
                                onPressed:_readingScale?null:_configureScale,
                                icon:_readingScale?const SizedBox(width:18,height:18,child:CircularProgressIndicator(strokeWidth:2)):const Icon(Icons.scale),
                                label:Text(_scaleWeightKg==null?'قراءة الميزان':_scaleStable?'وزن مستقر ${_scaleWeightKg!.toStringAsFixed(3)} كجم':'وزن غير مستقر ${_scaleWeightKg!.toStringAsFixed(3)} كجم'),
                              ),
                              OutlinedButton.icon(
                                onPressed:()=>showDialog<void>(context:context,builder:(context)=>AlertDialog(
                                  title:const Text('إعداد الميزان'),
                                  content:Column(mainAxisSize:MainAxisSize.min,children:[
                                    TextField(controller:_scaleHost,decoration:const InputDecoration(labelText:'عنوان IP')),
                                    const SizedBox(height:8),
                                    TextField(controller:_scalePort,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'المِنفذ')),
                                  ]),
                                  actions:[TextButton(onPressed:()=>Navigator.pop(context),child:const Text('إلغاء')),FilledButton(onPressed:(){Navigator.pop(context);_configureScale();},child:const Text('حفظ وقراءة'))],
                                )),
                                icon:const Icon(Icons.tune),
                                label:const Text('إعداد'),
                              ),
                            ],
                          ),
                        ),
                        Expanded(
                          child: filtered.isEmpty
                              ? DukkanEmptyState(
                                  icon: products.isEmpty ? Icons.cloud_download_outlined : Icons.search_off,
                                  title: products.isEmpty ? 'لا توجد أصناف محلية' : 'لا توجد نتائج مطابقة',
                                  message: products.isEmpty ? 'اضغط مزامنة الآن لتنزيل أصناف الفرع إلى هذا الجهاز.' : 'جرّب اسمًا أو كودًا أو باركودًا آخر.',
                                  action: products.isEmpty ? FilledButton.icon(onPressed: () => widget.onSync(), icon: const Icon(Icons.sync), label: const Text('مزامنة الأصناف')) : null,
                                )
                              : GridView.builder(
                                  padding: const EdgeInsets.all(8),
                                  gridDelegate:
                                      SliverGridDelegateWithFixedCrossAxisCount(
                                    crossAxisCount: wide ? 3 : 2,
                                    childAspectRatio: 1.55,
                                    crossAxisSpacing: 8,
                                    mainAxisSpacing: 8,
                                  ),
                                  itemCount: filtered.length,
                                  itemBuilder: (context, index) {
                                    final product = filtered[index];
                                    return Card(
                                      child: InkWell(
                                        onTap: () => setState(() {
                                          final weighedUnit = product.unit.trim().toLowerCase();
                                          final useScale = weighedUnit == 'kg' || weighedUnit == 'كيلو' || weighedUnit == 'جرام' || weighedUnit == 'g';
                                          if (useScale) {
                                            if (_scaleWeightKg == null || !_scaleStable) {
                                              _message('اقرأ وزنًا مستقرًا من الميزان قبل إضافة صنف موزون.');
                                              return;
                                            }
                                            final quantity = (weighedUnit == 'جرام' || weighedUnit == 'g') ? _scaleWeightKg! * 1000 : _scaleWeightKg!;
                                            _cart[product.id] = quantity;
                                          } else {
                                            _cart[product.id] = (_cart[product.id] ?? 0) + 1;
                                          }
                                        }),
                                        child: Padding(
                                          padding: const EdgeInsets.all(10),
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            mainAxisAlignment:
                                                MainAxisAlignment.spaceBetween,
                                            children: [
                                              Text(
                                                product.name,
                                                maxLines: 2,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                              Text(
                                                '${product.price.toStringAsFixed(2)} ج',
                                                style: const TextStyle(
                                                  color: _brand,
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                              Text(
                                                'المتاح: ${product.stock.toStringAsFixed(3)} ${product.unit}',
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  color: product.stock < 5
                                                      ? Colors.deepOrange
                                                      : Colors.grey,
                                                ),
                                              ),
                                              if (!product.stockInitialized)
                                                const Text(
                                                  'الرصيد غير مهيأ',
                                                  style: TextStyle(
                                                    color: Colors.red,
                                                    fontSize: 11,
                                                  ),
                                                ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    );
                                  },
                                ),
                        ),
                      ],
                    ),
                  ),
                  if (wide) const VerticalDivider(width: 1),
                  SizedBox(
                    width: wide ? 350 : constraints.maxWidth * .48,
                    child: Column(
                      children: [
                        const Padding(
                          padding: EdgeInsets.all(12),
                          child: Text(
                            'الفاتورة الحالية',
                            style: TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                        Expanded(
                          child: _cart.isEmpty
                              ? const DukkanEmptyState(
                                  icon: Icons.shopping_basket_outlined,
                                  title: 'الفاتورة فارغة',
                                  message: 'اختر صنفًا من القائمة أو ابحث بالكود أو الباركود.',
                                )
                              : ListView(
                            children: _cart.entries.map((entry) {
                              final product = products.firstWhere(
                                (item) => item.id == entry.key,
                              );
                              return ListTile(
                                title: Text(product.name),
                                subtitle: Text(
                                  '${entry.value} × ${product.price.toStringAsFixed(2)}',
                                ),
                                trailing: Wrap(
                                  children: [
                                    IconButton(
                                      onPressed: () => setState(() {
                                        _cart[entry.key] = entry.value + 1;
                                      }),
                                      icon: const Icon(
                                        Icons.add_circle_outline,
                                      ),
                                    ),
                                    IconButton(
                                      onPressed: () => setState(() {
                                        if (entry.value <= 1) {
                                          _cart.remove(entry.key);
                                        } else {
                                          _cart[entry.key] = entry.value - 1;
                                        }
                                      }),
                                      icon: const Icon(
                                        Icons.remove_circle_outline,
                                      ),
                                    ),
                                  ],
                                ),
                              );
                            }).toList(),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(12, 4, 12, 12),
                          child: Column(
                            children: [
                              TextField(
                                controller: _customer,
                                decoration: const InputDecoration(
                                  labelText:
                                      'معرّف العميل UUID (مطلوب عند وجود متبقي)',
                                  isDense: true,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  Expanded(
                                    child: TextField(
                                      controller: _discount,
                                      keyboardType: TextInputType.number,
                                      decoration: const InputDecoration(
                                        labelText: 'الخصم',
                                        isDense: true,
                                      ),
                                      onChanged: (_) => setState(() {}),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: TextField(
                                      controller: _paid,
                                      keyboardType: TextInputType.number,
                                      decoration: const InputDecoration(
                                        labelText: 'المدفوع',
                                        isDense: true,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              DropdownButtonFormField<String>(
                                initialValue: _payment,
                                decoration: const InputDecoration(
                                  labelText: 'طريقة الدفع',
                                  isDense: true,
                                ),
                                items: const [
                                  DropdownMenuItem(
                                    value: 'cash',
                                    child: Text('نقدي'),
                                  ),
                                  DropdownMenuItem(
                                    value: 'card',
                                    child: Text('بطاقة'),
                                  ),
                                  DropdownMenuItem(
                                    value: 'bank',
                                    child: Text('بنك'),
                                  ),
                                  DropdownMenuItem(
                                    value: 'credit',
                                    child: Text('آجل'),
                                  ),
                                ],
                                onChanged: (value) => setState(
                                  () => _payment = value ?? 'cash',
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                'الصافي قبل الضريبة: ${(subtotal - discount).toStringAsFixed(2)} ج',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              Text(
                                'الضريبة ${_taxRate.toStringAsFixed(2)}%: ${totals.tax.toStringAsFixed(2)} ج',
                              ),
                              Text(
                                'إجمالي الفاتورة: ${totals.total.toStringAsFixed(2)} ج',
                              ),
                              const SizedBox(height: 8),
                              SizedBox(
                                width: double.infinity,
                                child: FilledButton.icon(
                                  onPressed: _saving
                                      ? null
                                      : () => _checkout(products),
                                  icon: const Icon(Icons.check),
                                  label: Text(
                                    _saving
                                        ? 'جار الحفظ…'
                                        : 'حفظ الفاتورة دون إنترنت',
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              );
            },
          );
        },
      );
}

class InventoryScreen extends StatefulWidget{const InventoryScreen({super.key,required this.db,required this.auth,required this.onSync});final DukkanDatabase db;final DukkanAuthService auth;final Future<void> Function() onSync;@override State<InventoryScreen> createState()=>_InventoryScreenState();}
class _InventoryScreenState extends State<InventoryScreen>{String _search='';
  Future<void> _openingBalances(List<LocalProduct> products) async {
    if(products.isEmpty){ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('زامن الأصناف أولًا قبل ضبط رصيد أول المدة.')));return;}
    if(products.every((p)=>p.stockInitialized)){ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('أرصدة جميع الأصناف مهيأة لهذا الفرع. استخدم تسوية المخزون لأي تغيير جديد.')));return;}
    final saved=await widget.auth.savedCredentials();final branchId=saved['branchId'];
    if(branchId==null||branchId.isEmpty){ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('سجّل هذا الجهاز في الفرع أولًا.')));return;}
    final payload=await showDialog<Map<String,dynamic>>(context:context,builder:(_)=>OpeningBalancesDialog(products:products,branchId:branchId));
    if(payload==null)return;
    try{final result=await widget.auth.apiPost('inventory/opening-balances',data:payload);await widget.onSync();if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text('تم ضبط ${result.data['initializedProducts']} صنفًا. قيمة المخزون الافتتاحي ${result.data['openingInventoryValue']} جنيه.')));}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}
  }
  Future<void> _adjust(LocalProduct p) async {final c=TextEditingController();final v=await showDialog<double>(context:context,builder:(ctx)=>AlertDialog(title:Text('تسوية مخزون ${p.name}'),content:TextField(controller:c,keyboardType:const TextInputType.numberWithOptions(signed:true,decimal:true),decoration:const InputDecoration(labelText:'الزيادة أو النقص (مثال -2 أو 5)')),actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('إلغاء')),FilledButton(onPressed:()=>Navigator.pop(ctx,double.tryParse(c.text)),child:const Text('تأكيد'))]));if(v==null)return;final saved=await widget.auth.savedCredentials();try{await widget.db.recordOfflineInventoryAdjustment(id:_uuid.v4(),deviceId:saved['deviceId']!,actorGrant:await widget.auth.offlineGrant(),productId:p.id,delta:v);if(mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('تم حفظ التسوية محليًا.')));}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}}
  @override Widget build(BuildContext context)=>StreamBuilder<List<LocalProduct>>(stream:(widget.db.select(widget.db.localProducts)..orderBy([(t)=>OrderingTerm.asc(t.name)])).watch(),builder:(context,s){final products=s.data??[];return Column(children:[Padding(padding:const EdgeInsets.fromLTRB(12,12,12,4),child:Row(children:[Expanded(child:TextField(decoration:const InputDecoration(prefixIcon:Icon(Icons.search),labelText:'بحث عن صنف'),onChanged:(v)=>setState(()=>_search=v))),const SizedBox(width:8),FilledButton.tonalIcon(onPressed:()=>_openingBalances(products),icon:const Icon(Icons.playlist_add_check),label:const Text('رصيد أول المدة'))])),Expanded(child:ListView(children:products.where((p)=>p.name.contains(_search)||p.sku.contains(_search)).map((p)=>ListTile(leading:const Icon(Icons.inventory_2),title:Text(p.name),subtitle:Text('${p.sku} • ${p.stock.toStringAsFixed(3)} ${p.unit} • تكلفة ${p.cost.toStringAsFixed(2)}'),trailing:IconButton(onPressed:p.stockInitialized?()=>_adjust(p):null,icon:const Icon(Icons.tune),tooltip:'تسوية مخزون'))).toList()))]);});
}

class OpeningBalancesDialog extends StatefulWidget{const OpeningBalancesDialog({super.key,required this.products,required this.branchId});final List<LocalProduct> products;final String branchId;@override State<OpeningBalancesDialog> createState()=>_OpeningBalancesDialogState();}
class _OpeningBalancesDialogState extends State<OpeningBalancesDialog> {
  late String _productId;
  final _quantity = TextEditingController(text: '0');
  final _cost = TextEditingController(text: '0');
  final List<Map<String, dynamic>> _lines = [];

  @override
  void initState() {
    super.initState();
    final pending = widget.products.where((product) => !product.stockInitialized);
    _productId = (pending.isNotEmpty ? pending.first : widget.products.first).id;
  }

  @override
  void dispose() {
    _quantity.dispose();
    _cost.dispose();
    super.dispose();
  }

  void _add() {
    final quantity = double.tryParse(_quantity.text);
    final cost = double.tryParse(_cost.text);
    if (quantity == null ||
        cost == null ||
        !quantity.isFinite ||
        !cost.isFinite ||
        quantity < 0 ||
        cost < 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('أدخل كمية وتكلفة صحيحتين.')),
      );
      return;
    }
    if (_lines.any((line) => line['productId'] == _productId)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('تمت إضافة الصنف بالفعل.')),
      );
      return;
    }

    final product =
        widget.products.firstWhere((item) => item.id == _productId);
    setState(() {
      _lines.add({
        'productId': _productId,
        'quantity': quantity,
        'unitCost': cost,
        'name': product.name,
      });
    });
    _quantity.text = '0';
    _cost.text = product.cost.toString();
  }

  @override
  Widget build(BuildContext context) {
    final pending =
        widget.products.where((product) => !product.stockInitialized).toList();
    final eligible = pending.isEmpty ? widget.products : pending;
    if (!eligible.any((product) => product.id == _productId)) {
      _productId = eligible.first.id;
    }

    return AlertDialog(
      title: const Text('ضبط رصيد أول المدة'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'أدخل الكمية والتكلفة لكل صنف غير مهيأ في هذا الفرع. '
                'هذه الحركة تُرحّل إلى حساب المخزون والأرصدة الافتتاحية '
                'ولا يمكن تكرارها للصنف نفسه.',
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _productId,
                decoration: const InputDecoration(labelText: 'الصنف'),
                items: eligible
                    .map(
                      (product) => DropdownMenuItem(
                        value: product.id,
                        child: Text(
                          product.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    )
                    .toList(),
                onChanged: (value) {
                  if (value != null) setState(() => _productId = value);
                },
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _quantity,
                      keyboardType:
                          const TextInputType.numberWithOptions(decimal: true),
                      decoration: const InputDecoration(labelText: 'الكمية'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _cost,
                      keyboardType:
                          const TextInputType.numberWithOptions(decimal: true),
                      decoration:
                          const InputDecoration(labelText: 'تكلفة الوحدة'),
                    ),
                  ),
                ],
              ),
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: TextButton.icon(
                  onPressed: _add,
                  icon: const Icon(Icons.add),
                  label: const Text('إضافة الصنف'),
                ),
              ),
              if (_lines.isNotEmpty)
                ..._lines.map(
                  (line) => ListTile(
                    dense: true,
                    title: Text(line['name'].toString()),
                    subtitle: Text(
                      'كمية ${line['quantity']} × تكلفة ${line['unitCost']}',
                    ),
                    trailing: IconButton(
                      onPressed: () => setState(() => _lines.remove(line)),
                      icon: const Icon(Icons.delete_outline),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('إلغاء'),
        ),
        FilledButton(
          onPressed: _lines.isEmpty
              ? null
              : () => Navigator.pop(context, {
                    'branchId': widget.branchId,
                    'balances': _lines
                        .map((line) => {
                              'productId': line['productId'],
                              'quantity': line['quantity'],
                              'unitCost': line['unitCost'],
                            })
                        .toList(),
                  }),
          child: Text('حفظ ${_lines.length} صنف'),
        ),
      ],
    );
  }
}

class OperationsScreen extends StatefulWidget{const OperationsScreen({super.key,required this.db,required this.auth});final DukkanDatabase db;final DukkanAuthService auth;@override State<OperationsScreen> createState()=>_OperationsScreenState();}
class _OperationsScreenState extends State<OperationsScreen>{int _tab=0;@override Widget build(BuildContext context)=>Column(children:[NavigationBar(height:68,selectedIndex:_tab,onDestinationSelected:(v)=>setState(()=>_tab=v),destinations:const [NavigationDestination(icon:Icon(Icons.shopping_cart),label:'مشتريات'),NavigationDestination(icon:Icon(Icons.assignment_return),label:'مرتجعات'),NavigationDestination(icon:Icon(Icons.payments),label:'تحصيل/سداد')]),Expanded(child:[PurchaseScreen(db:widget.db,auth:widget.auth),ReturnScreen(db:widget.db,auth:widget.auth),PartyPaymentScreen(db:widget.db,auth:widget.auth)][_tab])]);}

class PurchaseScreen extends StatefulWidget{const PurchaseScreen({super.key,required this.db,required this.auth});final DukkanDatabase db;final DukkanAuthService auth;@override State<PurchaseScreen> createState()=>_PurchaseScreenState();}
class _PurchaseScreenState extends State<PurchaseScreen>{String? _productId;final _qty=TextEditingController(text:'1');final _cost=TextEditingController();final _supplier=TextEditingController();final _discount=TextEditingController(text:'0');final _paid=TextEditingController();String _method='cash';bool _busy=false;double _taxRate=0;
  @override void initState(){super.initState();widget.auth.configuredTaxRate().then((v){if(mounted)setState(()=>_taxRate=v);});}
  @override void dispose(){_qty.dispose();_cost.dispose();_supplier.dispose();_discount.dispose();_paid.dispose();super.dispose();}
  @override Widget build(BuildContext context)=>StreamBuilder<List<LocalProduct>>(stream:(widget.db.select(widget.db.localProducts)..orderBy([(t)=>OrderingTerm.asc(t.name)])).watch(),builder:(context,s){final products=s.data??[];if(products.isEmpty)return const Center(child:Text('زامن الأصناف أولًا.'));_productId??=products.first.id;final p=products.firstWhere((x)=>x.id==_productId,orElse:()=>products.first);if(_cost.text.isEmpty)_cost.text=p.cost.toString();final qty=double.tryParse(_qty.text)??0,cost=double.tryParse(_cost.text)??0,discount=double.tryParse(_discount.text)??0,rate=_taxRate;final subtotal=qty*cost;final previewSubtotal=subtotal.isFinite&&subtotal>0?subtotal:0.0;final previewDiscount=discount.isFinite?discount.clamp(0.0,previewSubtotal).toDouble():0.0;final totals=DocumentTotals.calculate(subtotal:previewSubtotal,discount:previewDiscount,taxRate:rate);return ListView(padding:const EdgeInsets.all(16),children:[const Text('تسجيل فاتورة مشتريات',style:TextStyle(fontSize:20,fontWeight:FontWeight.bold)),const SizedBox(height:12),DropdownButtonFormField<String>(value:_productId,decoration:const InputDecoration(labelText:'الصنف'),items:products.map((x)=>DropdownMenuItem(value:x.id,child:Text('${x.name} — ${x.stock.toStringAsFixed(2)}'))).toList(),onChanged:(v){setState(()=>_productId=v);final selected=products.where((x)=>x.id==v);if(selected.isNotEmpty)_cost.text=selected.first.cost.toString();}),const SizedBox(height:10),TextField(controller:_supplier,decoration:const InputDecoration(labelText:'معرّف المورد UUID (مطلوب عند وجود متبقي)')),const SizedBox(height:10),Row(children:[Expanded(child:TextField(controller:_qty,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'الكمية'),onChanged:(_)=>setState((){}))),const SizedBox(width:8),Expanded(child:TextField(controller:_cost,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'تكلفة الوحدة'),onChanged:(_)=>setState((){})))]),const SizedBox(height:10),TextField(controller:_discount,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'الخصم'),onChanged:(_)=>setState((){})),const SizedBox(height:10),Text('الصافي قبل الضريبة: ${(subtotal-discount).toStringAsFixed(2)} ج'),Text('الضريبة (${rate.toStringAsFixed(2)}%): ${totals.tax.toStringAsFixed(2)} ج'),Text('الإجمالي: ${totals.total.toStringAsFixed(2)} ج'),const SizedBox(height:10),TextField(controller:_paid,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'المدفوع')),DropdownButtonFormField<String>(value:_method,decoration:const InputDecoration(labelText:'طريقة الدفع'),items:const [DropdownMenuItem(value:'cash',child:Text('نقدي')),DropdownMenuItem(value:'bank',child:Text('بنك')),DropdownMenuItem(value:'card',child:Text('بطاقة')),DropdownMenuItem(value:'credit',child:Text('آجل'))],onChanged:(v)=>setState(()=>_method=v??'cash')),const SizedBox(height:16),FilledButton(onPressed:_busy?null:()async{final saved=await widget.auth.savedCredentials();final total=totals.total;setState(()=>_busy=true);try{await widget.db.recordOfflinePurchase(id:_uuid.v4(),deviceId:saved['deviceId']!,actorGrant:await widget.auth.offlineGrant(),items:[{'productId':p.id,'quantity':qty,'unitCost':cost}],total:total,paid:_method=='credit'?0:(double.tryParse(_paid.text.isEmpty?'0':_paid.text)??0),discountAmount:discount,taxRate:rate,paymentMethod:_method,supplierId:_supplier.text.trim().isEmpty?null:_supplier.text.trim());if(mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('تم حفظ المشتريات محليًا.')));}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}finally{if(mounted)setState(()=>_busy=false);}},child:Text(_busy?'جار الحفظ…':'حفظ فاتورة المشتريات'))]);});}

class ReturnScreen extends StatefulWidget{const ReturnScreen({super.key,required this.db,required this.auth});final DukkanDatabase db;final DukkanAuthService auth;@override State<ReturnScreen> createState()=>_ReturnScreenState();}
class _ReturnScreenState extends State<ReturnScreen> {
  bool _sale = true;
  String? _productId;
  final _doc = TextEditingController();
  final _qty = TextEditingController(text: '1');
  String _method = 'cash';

  @override
  void dispose() {
    _doc.dispose();
    _qty.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<List<LocalProduct>>(
        stream: widget.db.select(widget.db.localProducts).watch(),
        builder: (context, snapshot) {
          final products = snapshot.data ?? [];
          if (products.isEmpty) return const Center(child: Text('لا توجد أصناف محلية.'));
          _productId ??= products.first.id;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              const Text('تسجيل مرتجع', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
              const SizedBox(height: 12),
              SegmentedButton<bool>(
                segments: const [
                  ButtonSegment(value: true, label: Text('مرتجع بيع')),
                  ButtonSegment(value: false, label: Text('مرتجع مشتريات')),
                ],
                selected: {_sale},
                onSelectionChanged: (value) => setState(() => _sale = value.first),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _doc,
                decoration: InputDecoration(labelText: _sale ? 'معرّف فاتورة البيع الأصلية' : 'معرّف فاتورة المشتريات الأصلية'),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                value: _productId,
                decoration: const InputDecoration(labelText: 'الصنف'),
                items: products.map((p) => DropdownMenuItem(value: p.id, child: Text(p.name))).toList(),
                onChanged: (value) => setState(() => _productId = value),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _qty,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'الكمية المرتجعة'),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                value: _method,
                decoration: const InputDecoration(labelText: 'طريقة التسوية'),
                items: [
                  DropdownMenuItem(value: 'cash', child: Text(_sale ? 'رد نقدي' : 'استرداد نقدي من المورد')),
                  DropdownMenuItem(value: 'credit', child: Text(_sale ? 'رصيد للعميل' : 'خصم من رصيد المورد')),
                ],
                onChanged: (value) => setState(() => _method = value ?? 'cash'),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () async {
                  if (_doc.text.trim().isEmpty || _productId == null) {
                    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('أدخل رقم الفاتورة والصنف.')));
                    return;
                  }
                  final saved = await widget.auth.savedCredentials();
                  try {
                    if (_sale) {
                      await widget.db.recordOfflineSaleReturn(
                        id: _uuid.v4(),
                        deviceId: saved['deviceId']!,
                        actorGrant: await widget.auth.offlineGrant(),
                        saleId: _doc.text.trim(),
                        items: [{'productId': _productId, 'quantity': double.parse(_qty.text)}],
                        refundMethod: _method,
                      );
                    } else {
                      await widget.db.recordOfflinePurchaseReturn(
                        id: _uuid.v4(),
                        deviceId: saved['deviceId']!,
                        actorGrant: await widget.auth.offlineGrant(),
                        purchaseId: _doc.text.trim(),
                        items: [{'productId': _productId, 'quantity': double.parse(_qty.text)}],
                        refundMethod: _method,
                      );
                    }
                    if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('تم حفظ المرتجع محليًا.')));
                  } catch (error) {
                    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.toString())));
                  }
                },
                child: const Text('حفظ المرتجع'),
              ),
            ],
          );
        },
      );
}

class PartyPaymentScreen extends StatefulWidget{const PartyPaymentScreen({super.key,required this.db,required this.auth});final DukkanDatabase db;final DukkanAuthService auth;@override State<PartyPaymentScreen> createState()=>_PartyPaymentScreenState();}
class _PartyPaymentScreenState extends State<PartyPaymentScreen>{String _type='customer',_method='cash';final _party=TextEditingController(),_amount=TextEditingController();@override void dispose(){_party.dispose();_amount.dispose();super.dispose();}@override Widget build(BuildContext context)=>ListView(padding:const EdgeInsets.all(16),children:[const Text('تحصيل من عميل أو سداد لمورد',style:TextStyle(fontSize:20,fontWeight:FontWeight.bold)),const SizedBox(height:12),DropdownButtonFormField<String>(value:_type,decoration:const InputDecoration(labelText:'نوع الطرف'),items:const [DropdownMenuItem(value:'customer',child:Text('عميل — تحصيل')),DropdownMenuItem(value:'supplier',child:Text('مورد — سداد'))],onChanged:(v)=>setState(()=>_type=v??'customer')),const SizedBox(height:10),TextField(controller:_party,decoration:const InputDecoration(labelText:'معرّف العميل أو المورد')),const SizedBox(height:10),TextField(controller:_amount,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'المبلغ')),const SizedBox(height:10),DropdownButtonFormField<String>(value:_method,decoration:const InputDecoration(labelText:'طريقة الدفع'),items:const [DropdownMenuItem(value:'cash',child:Text('نقدي')),DropdownMenuItem(value:'bank',child:Text('بنك')),DropdownMenuItem(value:'card',child:Text('بطاقة'))],onChanged:(v)=>setState(()=>_method=v??'cash')),const SizedBox(height:16),FilledButton(onPressed:()async{final saved=await widget.auth.savedCredentials();try{await widget.db.recordOfflinePartyPayment(id:_uuid.v4(),deviceId:saved['deviceId']!,actorGrant:await widget.auth.offlineGrant(),partyType:_type,partyId:_party.text.trim(),amount:double.parse(_amount.text),paymentMethod:_method);if(mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('تم حفظ الحركة. ستُرحّل إلى الحساب عند المزامنة.')));}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}},child:const Text('حفظ الحركة'))]);}

class ReportsScreen extends StatefulWidget{const ReportsScreen({super.key,required this.auth});final DukkanAuthService auth;@override State<ReportsScreen> createState()=>_ReportsScreenState();}
class _ReportsScreenState extends State<ReportsScreen>{String _kind='trial-balance';bool _loading=false;dynamic _data;String? _error;
  Future<void> _load() async{setState(()=>_loading=true);try{final route=switch(_kind){'trial-balance'=>'reports/trial-balance','reconciliation'=>'reports/reconciliation','dashboard'=>'reports/dashboard','forecast'=>'reports/forecast','slow-movers'=>'reports/slow-movers','anomalies'=>'reports/anomalies','daily-sales'=>'reports/daily-sales','low-stock'=>'reports/low-stock','parties'=>'parties/summary','eta'=>'integrations/eta/documents','integration-status'=>'integrations/eta/status/all','audit'=>'reports/audit',_=>'reports/trial-balance'};final r=await widget.auth.apiGet(route);setState(()=>_data=r.data); }catch(e){setState(()=>_error=e.toString());}finally{if(mounted)setState(()=>_loading=false);}}
  @override Widget build(BuildContext context)=>Column(children:[Padding(padding:const EdgeInsets.all(12),child:DropdownButtonFormField<String>(value:_kind,decoration:const InputDecoration(labelText:'التقرير'),items:const [DropdownMenuItem(value:'trial-balance',child:Text('ميزان المراجعة')),DropdownMenuItem(value:'reconciliation',child:Text('مصالحة المحاسبة والمخزون')),DropdownMenuItem(value:'dashboard',child:Text('لوحة المؤشرات')),DropdownMenuItem(value:'forecast',child:Text('تقدير المبيعات 7 أيام')),DropdownMenuItem(value:'slow-movers',child:Text('الأصناف بطيئة الحركة')),DropdownMenuItem(value:'anomalies',child:Text('شذوذ المبيعات')),DropdownMenuItem(value:'daily-sales',child:Text('ملخص المبيعات')),DropdownMenuItem(value:'low-stock',child:Text('تنبيهات المخزون')),DropdownMenuItem(value:'parties',child:Text('أرصدة العملاء والموردين')),DropdownMenuItem(value:'eta',child:Text('حالة مستندات ETA')),DropdownMenuItem(value:'integration-status',child:Text('حالة التكاملات')),DropdownMenuItem(value:'audit',child:Text('سجل المراجعة'))],onChanged:(v)=>setState(()=>_kind=v??'trial-balance'))),FilledButton.icon(onPressed:_loading?null:_load,icon:const Icon(Icons.refresh),label:const Text('عرض التقرير')),if(_loading)const LinearProgressIndicator(),if(_error!=null)Padding(padding:const EdgeInsets.all(12),child:Text(_error!,style:const TextStyle(color:Colors.red))),Expanded(child:_render())]);
  Widget _render(){final d=_data;if(d==null)return const Center(child:Text('اختر التقرير واضغط عرض التقرير.'));if(d is Map){final rows=d['rows']??d['entries'];if(rows is List)return ListView(children:[...rows.map((r)=>_dataTile(Map<String,dynamic>.from(r as Map))) ]);return ListView(children:d.entries.map((e)=>ListTile(title:Text(e.key.toString()),subtitle:Text(e.value.toString()))).toList());}if(d is List)return ListView(children:d.map((r)=>_dataTile(Map<String,dynamic>.from(r as Map))).toList());return Center(child:Text(d.toString()));}
  Widget _dataTile(Map<String,dynamic> row)=>Card(child:ListTile(title:Text(row['name']?.toString()??row['description']?.toString()??row['document_id']?.toString()??row['code']?.toString()??row['action']?.toString()??'بيان'),subtitle:Text(row.entries.where((e)=>!['name','description'].contains(e.key)).map((e)=>'${e.key}: ${e.value}').join(' • '))));
}

class ManagementScreen extends StatelessWidget {
  const ManagementScreen({
    super.key,
    required this.auth,
    required this.db,
    required this.onSetupDevice,
    required this.onSync,
  });

  final DukkanAuthService auth;
  final DukkanDatabase db;
  final Future<void> Function() onSetupDevice;
  final Future<void> Function() onSync;

  @override
  Widget build(BuildContext context) => ListView(
        padding: const EdgeInsets.all(12),
        children: [
          _manageTile(
            context,
            Icons.people,
            'الموظفون والصلاحيات',
            'إضافة موظف وتحديد دوره',
            'auth/users',
            auth,
          ),
          _manageTile(
            context,
            Icons.store,
            'الفروع',
            'عرض الفروع وإضافة فرع',
            'branches',
            auth,
          ),
          _manageTile(
            context,
            Icons.people_alt,
            'العملاء',
            'حسابات العملاء وكشوفهم',
            'parties/customers',
            auth,
          ),
          _manageTile(
            context,
            Icons.local_shipping,
            'الموردون',
            'حسابات الموردين وكشوفهم',
            'suppliers',
            auth,
          ),
          _manageTile(
            context,
            Icons.qr_code_2,
            'الأصناف والباركود والرموز الضريبية',
            'إضافة الأصناف وتجهيز أكواد ETA',
            'products',
            auth,
          ),
          _manageTile(
            context,
            Icons.devices,
            'الأجهزة',
            'تسجيل جهاز أو متابعة الأجهزة',
            'devices',
            auth,
            onSetupDevice: onSetupDevice,
          ),
          Card(
            child: ListTile(
              leading: const Icon(Icons.fact_check),
              title: const Text('عمليات تحتاج مراجعة'),
              subtitle: const Text(
                'عرض العمليات المرفوضة وإعادة إرسالها بعد حل السبب',
              ),
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => ReviewScreen(db: db, auth: auth),
                ),
              ),
            ),
          ),
          Card(
            child: ListTile(
              leading: const Icon(Icons.sync),
              title: const Text('مزامنة الآن'),
              subtitle: const Text('رفع الحركات المعلقة وتنزيل التغييرات'),
              onTap: onSync,
            ),
          ),
          Card(
            child: ListTile(
              leading: const Icon(Icons.receipt_long),
              title: const Text('الملف الضريبي وإعداد الضريبة'),
              subtitle: const Text('بيانات التسجيل ومعدل ضريبة القيمة المضافة'),
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => TaxSettingsScreen(auth: auth),
                ),
              ),
            ),
          ),
        ],
      );
  Widget _manageTile(BuildContext c,IconData icon,String title,String sub,String route,DukkanAuthService auth,{Future<void> Function()? onSetupDevice})=>Card(child:ListTile(leading:Icon(icon),title:Text(title),subtitle:Text(sub),trailing:const Icon(Icons.chevron_left),onTap:()=>Navigator.push(c,MaterialPageRoute(builder:(_)=>EntityManagementScreen(auth:auth,route:route,title:title,onSetupDevice:onSetupDevice)))));
}

class EntityManagementScreen extends StatefulWidget{const EntityManagementScreen({super.key,required this.auth,required this.route,required this.title,this.onSetupDevice});final DukkanAuthService auth;final String route,title;final Future<void> Function()? onSetupDevice;@override State<EntityManagementScreen> createState()=>_EntityManagementScreenState();}
class _EntityManagementScreenState extends State<EntityManagementScreen>{bool _loading=true;dynamic _data;String? _error;@override void initState(){super.initState();_load();}
  Future<void> _load()async{setState(()=>_loading=true);try{final saved=await widget.auth.savedCredentials();final r=widget.route=='products'?await widget.auth.apiGet(widget.route,query:{'branchId':saved['branchId']}):await widget.auth.apiGet(widget.route);setState(()=>_data=r.data);_error=null;}catch(e){setState(()=>_error=e.toString());}finally{if(mounted)setState(()=>_loading=false);}}
  Future<void> _create()async{if(widget.route=='branches'){await _createBranch();return;}if(widget.route=='parties/customers'){await _createCustomer();return;}if(widget.route=='suppliers'){await _createSupplier();return;}if(widget.route=='auth/users'){await _createUser();return;}if(widget.route=='products'){await _createProduct();return;}}
  Future<void> _simpleDialog(String title,List<_FieldSpec> fields,Future<void> Function(Map<String,String>) save)async{final ctrls=<String,TextEditingController>{};for(final w in fields){ctrls[w.keyName]=TextEditingController();}final result=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(title:Text(title),content:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,children:fields.map((w)=>Padding(padding:const EdgeInsets.only(bottom:8),child:TextField(controller:ctrls[w.keyName],decoration:InputDecoration(labelText:w.label),keyboardType:w.keyboardType,obscureText:w.obscure))).toList())),actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('إلغاء')),FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('حفظ'))]));if(result==true){try{await save(ctrls.map((k,v)=>MapEntry(k,v.text.trim())));await _load();}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}}for(final c in ctrls.values){c.dispose();}}
  Future<void> _createCustomer()=>_simpleDialog('إضافة عميل',[_FieldSpec('name','اسم العميل'),_FieldSpec('phone','الهاتف'),_FieldSpec('taxRegistrationNumber','رقم التسجيل الضريبي'),_FieldSpec('creditLimit','حد الائتمان')],(v) async { await widget.auth.apiPost('parties/customers',data:{'name':v['name'],'phone':v['phone'],'taxRegistrationNumber':v['taxRegistrationNumber'],'creditLimit':double.tryParse(v['creditLimit']??'0')??0}); });
  Future<void> _createSupplier()=>_simpleDialog('إضافة مورد',[_FieldSpec('name','اسم المورد'),_FieldSpec('phone','الهاتف'),_FieldSpec('taxNumber','رقم التسجيل الضريبي')],(v) async { await widget.auth.apiPost('suppliers',data:{'name':v['name'],'phone':v['phone'],'taxNumber':v['taxNumber']}); });
  Future<void> _createBranch()=>_simpleDialog('إضافة فرع',[_FieldSpec('name','اسم الفرع'),_FieldSpec('code','كود الفرع')],(v) async { await widget.auth.apiPost('branches',data:v); });
  Future<void> _createProduct() => _simpleDialog(
        'إضافة صنف',
        [
          _FieldSpec('sku', 'كود الصنف الفريد'),
          _FieldSpec('name', 'اسم الصنف'),
          _FieldSpec('barcode', 'الباركود'),
          _FieldSpec('unit', 'الوحدة'),
          _FieldSpec('price', 'سعر البيع', keyboardType: TextInputType.number),
          _FieldSpec('cost', 'التكلفة', keyboardType: TextInputType.number),
          _FieldSpec('etaItemCode', 'كود GS1/EGS (إن وجد)'),
          _FieldSpec('etaItemCodeType', 'نوع الكود: GS1 أو EGS'),
          _FieldSpec('taxCategoryCode', 'كود فئة الضريبة ETA'),
        ],
        (values) async {
          final sku = (values['sku'] ?? '').trim();
          if (sku.isEmpty) throw StateError('كود الصنف مطلوب.');
          final unit = values['unit'] ?? '';
          final etaCode = (values['etaItemCode'] ?? '').trim();
          final etaCodeType = (values['etaItemCodeType'] ?? '').trim();
          final taxCategoryCode = (values['taxCategoryCode'] ?? '').trim();
          await widget.auth.apiPost(
            'products',
            data: {
              'sku': sku,
              'name': values['name'],
              'barcode': values['barcode'],
              'unit': unit.isEmpty ? 'قطعة' : unit,
              'price': double.tryParse(values['price'] ?? ''),
              'cost': double.tryParse(values['cost'] ?? ''),
              if (etaCode.isNotEmpty) 'etaItemCode': etaCode,
              if (etaCodeType.isNotEmpty)
                'etaItemCodeType': etaCodeType.toUpperCase(),
              if (taxCategoryCode.isNotEmpty)
                'taxCategoryCode': taxCategoryCode,
            },
          );
        },
      );
  Future<void> _createUser()=>_simpleDialog('إضافة موظف',[_FieldSpec('username','اسم المستخدم'),_FieldSpec('displayName','اسم الموظف'),_FieldSpec('password','كلمة مرور مؤقتة',obscure:true),_FieldSpec('roleCode','الدور: cashier أو manager'),_FieldSpec('branchId','معرّف الفرع')],(v) async { await widget.auth.apiPost('auth/users',data:{'username':v['username'],'displayName':v['displayName'],'password':v['password'],'roleCode':v['roleCode'],'branchId':v['branchId']}); });
  @override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:Text(widget.title),actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))]),floatingActionButton:widget.route=='devices'?FloatingActionButton.extended(onPressed:widget.onSetupDevice,icon:const Icon(Icons.add),label:const Text('تسجيل جهاز')):FloatingActionButton.extended(onPressed:_create,icon:const Icon(Icons.add),label:const Text('إضافة')),body:_loading?const Center(child:CircularProgressIndicator()):_error!=null?Center(child:Text(_error!)):ListView(children:( _data is List?_data as List:[]).map((e){final row=Map<String,dynamic>.from(e as Map);final name=row['name']??row['displayName']??row['username']??row['id']??'عنصر';return Card(child:ListTile(title:Text(name.toString()),subtitle:Text(row.entries.where((x)=>!['name','displayName','id'].contains(x.key)).map((x)=>'${x.key}: ${x.value}').join(' • ')),onTap:()=>_showDetail(row)));}).toList()));
  void _showDetail(Map<String,dynamic> row){
    if(widget.route=='parties/customers'||widget.route=='suppliers'){final id=row['id'].toString();final endpoint=widget.route=='suppliers'?'parties/suppliers/$id/ledger':'parties/customers/$id/ledger';Navigator.push(context,MaterialPageRoute(builder:(_)=>LedgerScreen(auth:widget.auth,route:endpoint,title:row['name'].toString())));return;}
    if(widget.route=='products'){_editProduct(row);return;}
    if(widget.route=='auth/users'){_editUser(row);return;}
    if(widget.route=='devices'){_revokeDevice(row);return;}
  }
  Future<void> _editProduct(Map<String,dynamic> row) async {
    final code=TextEditingController(text:row['eta_item_code']?.toString()??'');final category=TextEditingController(text:row['tax_category_code']?.toString()??'');String type=row['eta_item_code_type']?.toString()??'EGS';
    final ok=await showDialog<bool>(context:context,builder:(ctx)=>StatefulBuilder(builder:(ctx,setLocal)=>AlertDialog(title:Text('بيانات الصنف ${row['name']}'),content:Column(mainAxisSize:MainAxisSize.min,children:[TextField(controller:code,decoration:const InputDecoration(labelText:'كود GS1/EGS')),DropdownButtonFormField<String>(value:type,decoration:const InputDecoration(labelText:'نوع الكود'),items:const [DropdownMenuItem(value:'EGS',child:Text('EGS')),DropdownMenuItem(value:'GS1',child:Text('GS1'))],onChanged:(v)=>setLocal(()=>type=v??'EGS')),TextField(controller:category,decoration:const InputDecoration(labelText:'كود فئة الضريبة ETA'))]),actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('إلغاء')),FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('حفظ'))])));
    if(ok==true){try{await widget.auth.apiPatch('products/${row['id']}',data:{if(code.text.trim().isNotEmpty)'etaItemCode':code.text.trim(),'etaItemCodeType':type,if(category.text.trim().isNotEmpty)'taxCategoryCode':category.text.trim()});await _load();}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}}code.dispose();category.dispose();
  }
  Future<void> _editUser(Map<String,dynamic> row) async {
    final roles=(row['roles'] as List? ?? const []).cast<String>();String role=roles.contains('owner')?'owner':roles.contains('manager')?'manager':'cashier';bool active=row['active']==true;
    final changes=await showDialog<Map<String,dynamic>>(context:context,builder:(ctx)=>StatefulBuilder(builder:(ctx,setLocal)=>AlertDialog(title:Text('صلاحيات ${row['display_name']??row['username']}'),content:Column(mainAxisSize:MainAxisSize.min,children:[DropdownButtonFormField<String>(value:role,decoration:const InputDecoration(labelText:'الدور'),items:const [DropdownMenuItem(value:'cashier',child:Text('كاشير')),DropdownMenuItem(value:'manager',child:Text('مدير فرع')),DropdownMenuItem(value:'owner',child:Text('مالك'))],onChanged:(v)=>setLocal(()=>role=v??'cashier')),SwitchListTile(value:active,onChanged:(v)=>setLocal(()=>active=v),title:const Text('الحساب نشط'))]),actions:[TextButton(onPressed:()=>Navigator.pop(ctx),child:const Text('إلغاء')),FilledButton(onPressed:()=>Navigator.pop(ctx,{'roleCode':role,'active':active}),child:const Text('حفظ'))])));
    if(changes!=null){try{await widget.auth.apiPatch('auth/users/${row['id']}',data:changes);await _load();}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}}
  }
  Future<void> _revokeDevice(Map<String,dynamic> row) async {final confirm=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(title:const Text('إيقاف الجهاز؟'),content:Text('لن يتمكن ${row['name']} من المزامنة بعد الإيقاف.'),actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('إلغاء')),FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('إيقاف'))]));if(confirm==true){try{await widget.auth.apiDelete('devices/${row['id']}');await _load();}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}}}
}
class ReviewScreen extends StatefulWidget{const ReviewScreen({super.key,required this.db,required this.auth});final DukkanDatabase db;final DukkanAuthService auth;@override State<ReviewScreen> createState()=>_ReviewScreenState();}
class _ReviewScreenState extends State<ReviewScreen>{bool _busy=false;Future<void> _retry(OutboxEvent event)async{final grant=await widget.auth.offlineGrant();setState(()=>_busy=true);try{await widget.db.requeueReviewedEvent(eventId:event.eventId,actorGrant:grant);if(mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('أعيدت العملية إلى قائمة الانتظار. راجع السبب قبل المزامنة.')));}catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString())));}finally{if(mounted)setState(()=>_busy=false);}}@override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('مراجعة العمليات المرفوضة')),body:StreamBuilder<List<OutboxEvent>>(stream:(widget.db.select(widget.db.outboxEvents)..where((t)=>t.state.equals('review'))..orderBy([(t)=>OrderingTerm.asc(t.sequence)])).watch(),builder:(context,s){final rows=s.data??[];if(rows.isEmpty)return const Center(child:Text('لا توجد عمليات معلقة للمراجعة.'));return ListView(children:rows.map((e)=>Card(child:ListTile(title:Text('${e.eventType} • ${e.entityId}'),subtitle:Text('التسلسل ${e.sequence}\n${e.lastError??'لا يوجد سبب مسجل'}'),isThreeLine:true,trailing:IconButton(onPressed:_busy?null:()=>_retry(e),icon:const Icon(Icons.replay),tooltip:'إعادة المحاولة')))).toList());}));}

class _FieldSpec{const _FieldSpec(this.keyName,this.label,{this.keyboardType=TextInputType.text,this.obscure=false});final String keyName,label;final TextInputType keyboardType;final bool obscure;}

class LedgerScreen extends StatefulWidget{const LedgerScreen({super.key,required this.auth,required this.route,required this.title});final DukkanAuthService auth;final String route,title;@override State<LedgerScreen> createState()=>_LedgerScreenState();}
class _LedgerScreenState extends State<LedgerScreen>{dynamic _data;String? _error;@override void initState(){super.initState();widget.auth.apiGet(widget.route).then((r){if(mounted)setState(()=>_data=r.data);}).catchError((e){if(mounted)setState(()=>_error=e.toString());});}@override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:Text('كشف حساب ${widget.title}')),body:_error!=null?Center(child:Text(_error!)):_data==null?const Center(child:CircularProgressIndicator()):ListView(padding:const EdgeInsets.all(12),children:[Card(child:ListTile(title:Text(_data['balanceLabel']?.toString()??'الرصيد'),trailing:Text('${_data['balance']??0} ج',style:const TextStyle(fontSize:20,fontWeight:FontWeight.bold)))),...( (_data['entries'] as List? ??[]).map((e){final x=Map<String,dynamic>.from(e as Map);return ListTile(title:Text(x['description'].toString()),subtitle:Text('${x['document_type']} • ${x['occurred_at']}'),trailing:Text('مدين ${x['debit']}\nدائن ${x['credit']}',textAlign:TextAlign.end));}))]));}

class TaxSettingsScreen extends StatefulWidget{const TaxSettingsScreen({super.key,required this.auth});final DukkanAuthService auth;@override State<TaxSettingsScreen> createState()=>_TaxSettingsScreenState();}
class _TaxSettingsScreenState extends State<TaxSettingsScreen>{final _rate=TextEditingController();final _legal=TextEditingController();final _tax=TextEditingController();final _activity=TextEditingController();bool _loading=true;String? _message;@override void initState(){super.initState();_load();}Future<void> _load()async{try{final r=await widget.auth.apiGet('settings');final d=Map<String,dynamic>.from(r.data);_rate.text=(d['default_tax_rate']??0).toString();_legal.text=(d['legal_name']??'').toString();_tax.text=(d['tax_registration_number']??'').toString();_activity.text=(d['eta_activity_code']??'').toString();}catch(e){_message=e.toString();}finally{if(mounted)setState(()=>_loading=false);}}@override void dispose(){_rate.dispose();_legal.dispose();_tax.dispose();_activity.dispose();super.dispose();}@override Widget build(BuildContext context)=>Scaffold(appBar:AppBar(title:const Text('الإعدادات الضريبية والربط الإلكتروني')),body:_loading?const Center(child:CircularProgressIndicator()):ListView(padding:const EdgeInsets.all(16),children:[const Text('ضريبة القيمة المضافة',style:TextStyle(fontSize:18,fontWeight:FontWeight.bold)),TextField(controller:_rate,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'النسبة الافتراضية %')),const SizedBox(height:8),FilledButton(onPressed:()async{final n=double.tryParse(_rate.text);if(n==null||n<0||n>100){setState(()=>_message='النسبة يجب أن تكون بين 0 و100.');return;}try{await widget.auth.apiPatch('settings/tax-rate',data:{'taxRate':n});await widget.auth.saveTaxRate(n);setState(()=>_message='تم حفظ نسبة الضريبة.');}catch(e){setState(()=>_message=e.toString());}},child:const Text('حفظ نسبة الضريبة')),const Divider(height:32),const Text('ملف الممول المصري',style:TextStyle(fontSize:18,fontWeight:FontWeight.bold)),TextField(controller:_legal,decoration:const InputDecoration(labelText:'الاسم القانوني')),TextField(controller:_tax,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'رقم التسجيل الضريبي — 9 أرقام')),TextField(controller:_activity,decoration:const InputDecoration(labelText:'كود النشاط')),const SizedBox(height:10),FilledButton(onPressed:()async{try{await widget.auth.apiPatch('settings/tax-profile',data:{'legalName':_legal.text,'taxRegistrationNumber':_tax.text,'etaActivityCode':_activity.text});setState(()=>_message='تم حفظ بيانات الممول؛ لم يتم اعتماد التكامل بعد.');}catch(e){setState(()=>_message=e.toString());}},child:const Text('حفظ بيانات الممول')),const Divider(height:32),const Text('الفاتورة والإيصال الإلكتروني',style:TextStyle(fontSize:18,fontWeight:FontWeight.bold)),const Text('تُجهّز مستندات البيع في قائمة انتظار. يلزم تسجيل نظام الممول لدى مصلحة الضرائب، وضبط بيانات الاعتماد وشهادة الختم الإلكتروني وأكواد GS1/EGS، ثم مطابقة المستند مع إصدار SDK الحالي قبل الإرسال.'),const SizedBox(height:10),FilledButton.tonal(onPressed:()async{try{final r=await widget.auth.apiGet('integrations/eta/status');if(context.mounted)showDialog(context:context,builder:(_)=>AlertDialog(title:const Text('حالة تكامل ETA'),content:Text(r.data.toString()),actions:[TextButton(onPressed:()=>Navigator.pop(context),child:const Text('إغلاق'))]));}catch(e){setState(()=>_message=e.toString());}},child:const Text('عرض حالة الربط')),if(_message!=null)Padding(padding:const EdgeInsets.all(12),child:Text(_message!,style:const TextStyle(color:Colors.deepOrange))) ]));}
