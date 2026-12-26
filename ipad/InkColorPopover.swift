import UIKit

private final class StyleRow:UIView {
    let pick=uiButton(),remove=uiButton("","minus.circle",label:"스타일 지우기")
    let title=uiLabel(14,.medium,InkChrome.label)
    let sample=StrokeSample()
    override init(frame:CGRect) {
        super.init(frame:frame)
        layer.cornerRadius=13;layer.cornerCurve = .continuous
        layer.borderColor=InkChrome.accent.cgColor
        backgroundColor=InkChrome.raised
        sample.layer.cornerRadius=8;sample.clipsToBounds=true
        sample.backgroundColor = .white
        remove.tintColor=InkChrome.subtle
        for v in [title,sample,pick,remove] as [UIView] {addSubview(v)}
    }
    required init?(coder:NSCoder){fatalError()}
    func show(_ style:InkPalette.Style,marker:Bool,active:Bool) {
        let text=InkPalette.name(style.rgb)+" · "+PenSettings.measure(style.width*0.21)
        title.text=text
        title.adjustsFontSizeToFitWidth=true
        title.minimumScaleFactor=0.8
        pick.accessibilityLabel=text
        pick.accessibilityTraits=active ? [.button,.selected]:[.button]
        remove.accessibilityLabel=text+" 스타일 지우기"
        layer.borderWidth=active ? 1.8:0
        sample.marker=marker
        sample.varying=style.pressure
        sample.color=UIColor(rgb:style.rgb).withAlphaComponent(style.opacity)
        sample.nib=style.width
        sample.setNeedsDisplay()
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=bounds.width
        let x=(w*0.46).rounded()
        sample.frame=CGRect(x:9,y:9,width:max(1,x-19),height:36)
        title.frame=CGRect(x:x,y:0,width:max(1,w-x-44),height:54)
        pick.frame=CGRect(x:0,y:0,width:max(1,w-44),height:54)
        remove.frame=CGRect(x:w-44,y:0,width:44,height:54)
    }
}

// The rail colour opens this popover. Selecting a tool a second time instead
// keeps the existing width control a single tap away.
final class InkColorPopover:UIViewController,UITextFieldDelegate,UIColorPickerViewControllerDelegate {
    weak var owner:BoardController?
    let tabs=UISegmentedControl(items:["격자","컬러휠","팔레트","스타일"])
    let field=ColorField()
    private let scroll=UIScrollView(),row=UIScrollView()
    private let titleText=uiLabel(17,.semibold,InkChrome.label)
    private let caption=uiLabel(13,.medium,InkChrome.subtle)
    private let hint=uiLabel(13,.regular,InkChrome.subtle)
    private let divider=UIView(),badge=UIView()
    private let preview=UIView()
    private let hex=UITextField()
    private let picker=uiButton("","eyedropper",label:"시스템 색상 선택기")
    private let plus=uiButton("","plus",label:"색상 추가")
    private let manage=uiButton("","ellipsis",label:"팔레트 관리")
    private let checkmark=UIImageView(image:UIImage(systemName:"checkmark.circle.fill"))
    private let previewLine=StrokeSample()
    private let saveStyle=uiButton("현재 스타일 저장")
    private let changeBrush=uiButton("굵기 설정")
    private let dots=(0...InkPalette.slots).map{_ in InkSwatch(frame:.zero)}
    private var savedRows=[StyleRow]()
    private var marker=false
    private var mode:Int {tabs.selectedSegmentIndex}
    private var bank:InkPalette {marker ? (owner?.pens.markers ?? InkPalette(marker:true)):(owner?.pens.writers ?? InkPalette(marker:false))}
    private var lastSelection:Int?
    private var addFromSystem=false
    private var replacingHex=false
    override func viewDidLoad(){
        super.viewDidLoad()
        marker=owner?.pens.isMarker ?? false
        overrideUserInterfaceStyle = .dark
        view.backgroundColor=InkChrome.shell
        view.tintColor=InkChrome.accent
        preferredContentSize=CGSize(width:352,height:458)
        popoverPresentationController?.backgroundColor=InkChrome.shell
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.delaysContentTouches=false;scroll.canCancelContentTouches=false
        scroll.alwaysBounceVertical=false;scroll.showsVerticalScrollIndicator=false
        view.addSubview(scroll)
        tabs.selectedSegmentIndex=0
        tabs.selectedSegmentTintColor=UIColor(rgb:0x63636a)
        tabs.backgroundColor=InkChrome.raised
        tabs.addTarget(self,action:#selector(switchTab),for:.valueChanged)
        view.addSubview(tabs)
        for v in [titleText,divider,badge,field,preview,hex,picker,checkmark,caption,row,manage,plus,
                  hint,previewLine,saveStyle,changeBrush] as [UIView] {scroll.addSubview(v)}
        badge.backgroundColor=UIColor(rgb:0x2b2b30)
        badge.layer.cornerRadius=14;badge.layer.cornerCurve = .continuous
        divider.backgroundColor=InkChrome.hairline
        titleText.textAlignment = .center
        hint.numberOfLines=2
        hint.textAlignment = .center
        checkmark.tintColor=InkChrome.accent
        checkmark.contentMode = .scaleAspectFit
        previewLine.backgroundColor = .white
        previewLine.layer.cornerRadius=12;previewLine.clipsToBounds=true
        preview.layer.cornerRadius=9;preview.layer.borderWidth=1
        preview.layer.borderColor=UIColor.white.withAlphaComponent(0.3).cgColor
        hex.textColor=InkChrome.accent
        hex.font = .monospacedSystemFont(ofSize:14,weight:.medium)
        hex.keyboardType = .asciiCapable
        hex.autocapitalizationType = .allCharacters
        hex.autocorrectionType = .no
        hex.spellCheckingType = .no
        hex.returnKeyType = .done
        hex.accessibilityLabel="색상 코드"
        hex.delegate=self
        hex.addTarget(self,action:#selector(typeHex),for:.editingChanged)
        field.addTarget(self,action:#selector(dragColor),for:.valueChanged)
        field.addTarget(self,action:#selector(commitColor),for:.primaryActionTriggered)
        row.showsHorizontalScrollIndicator=false;row.delaysContentTouches=false
        row.contentInsetAdjustmentBehavior = .never
        for dot in dots {
            dot.diameter=29
            dot.addAction(UIAction{[weak self,weak dot] _ in
                guard let self,let dot else {return}
                self.choose(dot.rgb)
            },for:.touchUpInside)
            row.addSubview(dot)
        }
        picker.tintColor=InkChrome.accent;manage.tintColor=InkChrome.accent
        manage.showsMenuAsPrimaryAction=true
        plus.backgroundColor=InkChrome.raised
        plus.layer.cornerRadius=18
        InkChrome.style(plus)
        for v in [saveStyle,changeBrush] {
            v.setTitleColor(InkChrome.accent,for:.normal)
            v.setTitleColor(InkChrome.subtle,for:.disabled)
            v.backgroundColor=InkChrome.raised
        }
        picker.addTarget(self,action:#selector(moreColors),for:.touchUpInside)
        plus.addTarget(self,action:#selector(addColor),for:.touchUpInside)
        saveStyle.addTarget(self,action:#selector(storeStyle),for:.touchUpInside)
        changeBrush.addTarget(self,action:#selector(brush),for:.touchUpInside)
        refresh()
    }
    override func viewDidLayoutSubviews(){
        super.viewDidLayoutSubviews()
        let f=view.safeAreaLayoutGuide.layoutFrame
        let w=f.width
        guard w>120,f.height>92 else {return}
        tabs.frame=CGRect(x:f.minX+12,y:f.maxY-47,width:w-24,height:36)
        scroll.frame=CGRect(x:f.minX,y:f.minY,width:w,height:f.height-54)
        titleText.frame=CGRect(x:55,y:0,width:w-110,height:53)
        divider.frame=CGRect(x:0,y:52,width:w,height:0.5)
        var end:CGFloat=402
        if mode<=1 {
            let span=min((w-36)/12*10,264)
            let h=min(264,max(192,scroll.bounds.height-145))
            let height=mode==1 ? h:min(h,span)
            field.frame=CGRect(x:18,y:65,width:w-36,height:height)
            let bottom=field.frame.maxY+1
            picker.frame=CGRect(x:w-51,y:57,width:44,height:44)
            caption.frame=CGRect(x:18,y:bottom,width:w-164,height:27)
            preview.frame=CGRect(x:w-117,y:bottom+5,width:18,height:18)
            hex.frame=CGRect(x:w-92,y:bottom-4,width:84,height:36)
            row.frame=CGRect(x:10,y:bottom+27,width:w-73,height:47)
            plus.frame=CGRect(x:w-54,y:bottom+33,width:36,height:36)
            end=bottom+75
        } else if mode==2 {
            badge.frame=CGRect(x:12,y:66,width:w-24,height:109)
            checkmark.frame=CGRect(x:24,y:81,width:17,height:17)
            caption.frame=CGRect(x:48,y:68,width:w-110,height:43)
            manage.frame=CGRect(x:w-60,y:68,width:44,height:43)
            plus.frame=CGRect(x:w-54,y:9,width:36,height:36)
            row.frame=CGRect(x:18,y:112,width:w-36,height:50)
            hint.frame=CGRect(x:18,y:183,width:w-36,height:52)
            end=235
        } else {
            caption.frame=CGRect(x:18,y:59,width:w-140,height:38)
            changeBrush.frame=CGRect(x:w-119,y:62,width:103,height:32)
            previewLine.frame=CGRect(x:16,y:106,width:w-32,height:55)
            saveStyle.frame=CGRect(x:16,y:171,width:w-32,height:42)
            hint.frame=CGRect(x:20,y:226,width:w-40,height:58)
            end=225
            for row in savedRows {
                row.frame=CGRect(x:16,y:end,width:w-32,height:54)
                end+=62
            }
            if savedRows.isEmpty {end=286}
        }
        scroll.contentSize=CGSize(width:w,height:end)
        let spacing=min(49,max(42,floor(row.frame.width/CGFloat(max(1,bank.visible.count)))))
        for (i,b) in dots.enumerated() where !b.isHidden {
            b.frame=CGRect(x:CGFloat(i)*spacing,y:0,width:spacing,height:row.bounds.height)
        }
        row.contentSize=CGSize(width:spacing*CGFloat(bank.visible.count),height:row.bounds.height)
        if lastSelection != bank.selected,let i=bank.visible.firstIndex(of:bank.selected),mode<3 {
            row.scrollRectToVisible(dots[i].frame,animated:false)
            lastSelection=bank.selected
        }
    }
    @objc private func switchTab(){
        hex.resignFirstResponder()
        scroll.setContentOffset(.zero,animated:false)
        if PaperStyle.speed>0 {
            let transition=CATransition()
            transition.duration=0.14;transition.type = .fade
            scroll.layer.add(transition,forKey:"page")
        }
        lastSelection=nil
        refresh()
    }
    private func refresh(){
        guard let owner,owner.pens.isMarker==marker,owner.pens.tool != .eraser else {
            if presentingViewController != nil {dismiss(animated:false)}
            return
        }
        let book=bank
        let group=marker ? "형광펜":"펜"
        titleText.text=["색상","색상","팔레트","스타일"][mode]
        field.isHidden=mode>1;field.wheel=mode==1
        field.display(book.selected)
        picker.isHidden=mode != 1
        badge.isHidden=mode != 2;checkmark.isHidden=mode != 2
        manage.isHidden=mode != 2
        row.isHidden=mode==3;plus.isHidden=mode==3
        preview.isHidden=mode>1;hex.isHidden=mode>1
        presentValue(book.selected)
        caption.font = .systemFont(ofSize:mode==2 ? 15:13,weight:.medium)
        caption.textColor=mode==2 ? InkChrome.label:InkChrome.subtle
        caption.text=mode==3 ? group+" · "+owner.pens.widthLabel:group+" 팔레트"
        for (i,b) in dots.enumerated() {
            b.isHidden=i>=book.visible.count
            if !b.isHidden {b.display(book.visible[i],selected:book.visible[i]==book.selected)}
        }
        let free=book.favorites.count<InkPalette.slots
        plus.isEnabled=free
        plus.alpha=free ? 1:0.4
        plus.accessibilityLabel=free ? (book.favorites.contains(book.selected) ? "새 색상 추가":"이 색상 저장"):"팔레트가 가득 찼어요"
        hint.isHidden=mode<2
        if mode==2 {
            if !free {hint.text="팔레트 관리에서 저장한 색을 정리할 수 있어요."}
            else if !book.favorites.contains(book.selected) {hint.text="지금 고른 색을 계속 쓰려면 +를 눌러 저장하세요."}
            else if marker {hint.text="형광펜으로 선지 번호에 표시해도 답안은 바뀌지 않아요."}
            else if owner.pens.automatic {hint.text="검정과 하늘색 펜으로 선지 번호를 체크하면\n답안에 바로 반영돼요."}
            else {hint.text="선지 자동 인식이 꺼져 있어요.\n펜을 다시 눌러 설정을 바꿀 수 있어요."}
            let actions=book.saved.map { rgb in
                UIAction(title:InkPalette.name(rgb)+" 지우기",image:UIImage(systemName:"minus.circle"),attributes:.destructive){ [weak self] _ in
                    self?.unpin(rgb)
                }
            }
            let add=UIAction(title:"새 색상 추가",image:UIImage(systemName:"plus"),attributes:free ? []:.disabled){ [weak self] _ in
                self?.systemPicker(pin:true)
            }
            manage.menu=UIMenu(children:[add]+actions)
        }
        for v in [previewLine,saveStyle,changeBrush] as [UIView]{v.isHidden=mode != 3}
        for v in savedRows {v.removeFromSuperview()}
        savedRows.removeAll()
        if mode==3 {
            let style=owner.pens.style
            previewLine.marker=marker;previewLine.color=owner.pens.color
            previewLine.nib=owner.pens.width;previewLine.varying=style.pressure
            previewLine.setNeedsDisplay()
            let exists=book.styles.contains(style)
            saveStyle.setTitle(exists ? "저장된 스타일":book.styles.count>=8 ? "스타일 8개 저장됨":"현재 스타일 저장",for:.normal)
            saveStyle.isEnabled = !exists && book.styles.count<8
            hint.isHidden = !book.styles.isEmpty
            hint.text=marker ? "자주 쓰는 형광펜 색과 굵기, 농도를\n함께 저장할 수 있어요.":"자주 쓰는 펜 색과 굵기, 필압 설정을\n함께 저장할 수 있어요."
            for value in book.styles {
                let v=StyleRow()
                v.show(value,marker:marker,active:value==style)
                v.pick.addAction(UIAction{[weak self] _ in
                    guard let self,let owner=self.owner,owner.pens.isMarker==self.marker else {return}
                    owner.pens.restoreStyle(value)
                    owner.applyPen()
                    self.refresh()
                },for:.touchUpInside)
                v.remove.addAction(UIAction{[weak self] _ in
                    self?.owner?.pens.updateBank{$0.removeStyle(value)}
                    self?.refresh()
                },for:.touchUpInside)
                scroll.addSubview(v);savedRows.append(v)
            }
        }
        view.setNeedsLayout()
    }
    private func presentValue(_ rgb:Int){
        if !hex.isFirstResponder {hex.text=InkPalette.hex(rgb)}
        preview.backgroundColor=UIColor(rgb:rgb)
        hex.textColor=InkChrome.accent
    }
    @objc private func typeHex(){
        if let rgb=InkPalette.parse(hex.text ?? "") {presentValue(rgb)}
        else {hex.textColor=InkChrome.subtle}
    }
    func textFieldDidBeginEditing(_ textField:UITextField){
        DispatchQueue.main.async {[weak self] in self?.hex.selectAll(nil)}
    }
    func textFieldShouldReturn(_ textField:UITextField)->Bool {
        if InkPalette.parse(textField.text ?? "")==nil {
            textField.textColor = .systemRed
            return false
        }
        textField.resignFirstResponder()
        return true
    }
    func textFieldDidEndEditing(_ textField:UITextField) {
        guard !replacingHex else {return}
        if let rgb=InkPalette.parse(textField.text ?? "") {choose(rgb)}
        else {presentValue(bank.selected)}
    }
    @objc private func dragColor(){presentValue(field.rgb)}
    @objc private func commitColor(){choose(field.rgb)}
    func choose(_ rgb:Int,pin:Bool=false){
        guard let owner,owner.pens.isMarker==marker,owner.pens.tool != .eraser else {return}
        if hex.isFirstResponder {
            replacingHex=true
            hex.text=InkPalette.hex(rgb)
            hex.resignFirstResponder()
            replacingHex=false
        }
        if pin {owner.pens.updateBank{_=$0.pin(rgb)}}
        owner.selectTint(rgb,marker:marker)
        refresh()
    }
    private func unpin(_ rgb:Int){
        guard let owner else {return}
        owner.pens.updateBank{$0.remove(rgb)}
        choose(bank.selected)
    }
    @objc private func addColor(){
        hex.resignFirstResponder()
        if bank.favorites.contains(bank.selected) {systemPicker(pin:true)}
        else {choose(bank.selected,pin:true)}
    }
    @objc private func moreColors(){systemPicker(pin:false)}
    private func systemPicker(pin:Bool){
        guard presentedViewController==nil else {return}
        hex.resignFirstResponder()
        addFromSystem=pin
        let panel=UIColorPickerViewController()
        panel.overrideUserInterfaceStyle = .dark
        panel.selectedColor=UIColor(rgb:bank.selected)
        panel.supportsAlpha=false
        panel.delegate=self
        panel.modalPresentationStyle = .popover
        if let p=panel.popoverPresentationController {
            let anchor=pin ? plus:picker
            p.sourceView=anchor;p.sourceRect=anchor.bounds
        }
        present(panel,animated:PaperStyle.speed>0)
    }
    func colorPickerViewController(_ viewController:UIColorPickerViewController,didSelect color:UIColor,continuously:Bool) {
        guard !continuously,let rgb=color.inkComponents?.rgb else {return}
        // The system panel may stay up for several selections. Pin only
        // the final one on dismissal, never an intermediate slider value.
        choose(rgb)
    }
    func colorPickerViewControllerDidFinish(_ viewController:UIColorPickerViewController){
        if let rgb=viewController.selectedColor.inkComponents?.rgb {
            choose(rgb,pin:addFromSystem)
        }
    }
    @objc private func storeStyle(){
        guard let owner else {return}
        let value=owner.pens.style
        owner.pens.updateBank{$0.store(value)}
        refresh()
        view.layoutIfNeeded()
        if let last=savedRows.last {scroll.scrollRectToVisible(last.frame,animated:PaperStyle.speed>0)}
    }
    @objc private func brush(){
        let board=owner
        dismiss(animated:PaperStyle.speed>0){[weak board] in
            board?.palette(at:board?.bar.strip.thickness,expanded:true)
        }
    }
}
