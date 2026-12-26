# Isolated simulator-only project. Never bundle a test runner with the IPA.
require 'xcodeproj'
x=Xcodeproj::Project.new('Finger.xcodeproj')
app=x.new_target(:application,'YuStudy',:ios,'18.0')
tests=x.new_target(:ui_test_bundle,'FingerTests',:ios,'18.0')
tests.add_dependency(app)
[app,tests].each do |t|
 t.build_configurations.each do |bc|
  c=bc.build_settings
  c['PRODUCT_NAME']='$(TARGET_NAME)'
  c['SDKROOT']='iphoneos'
  c['IPHONEOS_DEPLOYMENT_TARGET']='18.0'
  c['SWIFT_VERSION']='5.0'
  c['TARGETED_DEVICE_FAMILY']='2'
  c['SWIFT_ACTIVE_COMPILATION_CONDITIONS']='SIM_CHECK'
  c['ENABLE_USER_SCRIPT_SANDBOXING']='YES'
  if t==tests
   c['GENERATE_INFOPLIST_FILE']='YES'
   c['TEST_TARGET_NAME']='YuStudy'
   c['PRODUCT_BUNDLE_IDENTIFIER']='com.yustudy.fingertests'
  else
   c['PRODUCT_BUNDLE_IDENTIFIER']='com.yustudy.pencil'
   c['INFOPLIST_FILE']='ipad/Info.plist'
  end
 end
end
Dir['ipad/*.swift'].sort.each {|f|app.source_build_phase.add_file_reference(x.main_group.new_file(f))}
tests.source_build_phase.add_file_reference(x.main_group.new_file('ipad/qa/FingerTests.swift'))
folder=x.main_group.new_file('build/sim/YuStudy.app/Web')
folder.last_known_file_type='folder'
app.resources_build_phase.add_file_reference(folder)
x.root_object.attributes['TargetAttributes']={tests.uuid=>{'TestTargetID'=>app.uuid}}
x.save
scheme=Xcodeproj::XCScheme.new
scheme.configure_with_targets(app,tests,launch_target:true)
scheme.save_as(x.path,'YuStudy',true)
