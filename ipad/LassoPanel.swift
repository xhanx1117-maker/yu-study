import UIKit
import PencilKit

// An in-place, non-editable menu for the selection. Keep all touches on
// the panel until dismissal. No text input or system edit menu is involved.
final class LassoPanel:UIView {
    private enum Page {case actions,style,layers}
    private weak var editor:InkLasso?
    private let token:Int
    private let root:Page
    private let plate=UIVisualEffectView(effect:UIBlurEffect(style:.systemChromeMaterialDark))
    private let dismiss=UIControl()
    private let scroller=UIScrollView()
    private let stack=UIStackView()
    private var height:CGFloat=0
    private var area=CGRect.zero
    private var anchor=CGRect.zero

    init(_ editor:InkLasso,style:Bool) {
        self.editor=editor
        token=editor.revision
        root=style ? .style:.actions
        super.init(frame:.zero)
        overrideUserInterfaceStyle = .dark
        accessibilityViewIsModal=true
        dismiss.addAction(UIAction{ [weak editor] _ in editor?.dismissDetails() },for:.touchUpInside)
        addSubview(dismiss)
        let shade=UIView()
        shade.layer.shadowOpacity=0.21
        shade.layer.shadowColor=UIColor.black.cgColor
        shade.layer.shadowOffset=CGSize(width:0,height:5)
        shade.layer.shadowRadius=16
        shade.isUserInteractionEnabled=false
        addSubview(shade)
        shadow=shade
        plate.layer.cornerRadius=22
        plate.layer.cornerCurve = .continuous
        plate.clipsToBounds=true
        addSubview(plate)
        scroller.contentInsetAdjustmentBehavior = .never
        scroller.delaysContentTouches=false
        scroller.indicatorStyle = .white
        plate.contentView.addSubview(scroller)
        stack.axis = .vertical
        scroller.addSubview(stack)
        render(root)
    }
    required init?(coder:NSCoder){fatalError()}
    private weak var shadow:UIView?
    override func accessibilityPerformEscape()->Bool {editor?.dismissDetails() ?? false}

    func place(in host:UIView,room:CGRect,selection:CGRect) {
        frame=host.bounds
        dismiss.frame=bounds
        area=room.insetBy(dx:8,dy:8)
        anchor=selection
        position()
    }
    private func position(){
        guard area.width>50,area.height>50 else {return}
        let w=min(256,area.width),h=min(height+12,area.height)
        let gap:CGFloat=14
        var x=anchor.midX-w/2,y=anchor.midY-h/2
        // Prefer open space above the ink, then a free side. Never put a
        // row outside the visible sheet, even in a compact iPad window.
        if anchor.minY-gap-h>=area.minY {y=anchor.minY-gap-h}
        else if anchor.maxX+gap+w<=area.maxX {x=anchor.maxX+gap}
        else if anchor.minX-gap-w>=area.minX {x=anchor.minX-gap-w}
        else if anchor.maxY+gap+h<=area.maxY {y=anchor.maxY+gap}
        else {y=anchor.midY>area.midY ? area.minY:area.maxY-h}
        x=max(area.minX,min(x,area.maxX-w))
        y=max(area.minY,min(y,area.maxY-h))
        plate.frame=CGRect(x:floor(x),y:floor(y),width:w,height:h)
        shadow?.frame=plate.frame
        shadow?.layer.shadowPath=UIBezierPath(roundedRect:plate.bounds,cornerRadius:22).cgPath
        scroller.frame=plate.bounds
        stack.frame=CGRect(x:6,y:6,width:w-12,height:height)
        scroller.contentSize=CGSize(width:w,height:height+12)
        scroller.isScrollEnabled=height+12>h
    }
    private func add(_ view:UIView,_ size:CGFloat=44){
        stack.addArrangedSubview(view)
        view.heightAnchor.constraint(equalToConstant:size).isActive=true
        height+=size
    }
    private func rule(){
        let v=UIView(),line=UIView()
        line.backgroundColor=UIColor.white.withAlphaComponent(0.17)
        line.frame=CGRect(x:10,y:4,width:220,height:0.5)
        v.frame=CGRect(x:0,y:0,width:240,height:9)
        line.autoresizingMask = .flexibleWidth
        v.addSubview(line)
        add(v,9)
    }
    private func make(_ title:String,_ symbol:String?=nil,red:Bool=false,
                      selected:Bool=false,footer:Bool=false,
                      perform:@escaping(LassoPanel)->Void)->UIButton {
        let button=UIButton(type:.system)
        var config=UIButton.Configuration.plain()
        config.baseForegroundColor=red ? UIColor(rgb:0xff928d):InkChrome.label
        var text=AttributedString(title)
        text.font=UIFont.systemFont(ofSize:footer ? 12:15,weight:.regular)
        config.attributedTitle=text
        config.imagePlacement=footer ? .top:.leading
        config.imagePadding=footer ? 5:13
        if let symbol {
            config.image=UIImage(systemName:symbol,withConfiguration:UIImage.SymbolConfiguration(pointSize:footer ? 16:15,weight:.regular))
        }
        config.contentInsets=NSDirectionalEdgeInsets(top:0,leading:footer ? 1:13,bottom:0,trailing:footer ? 1:10)
        button.configuration=config
        button.contentHorizontalAlignment=footer ? .center:.leading
        button.accessibilityLabel=title
        button.accessibilityTraits=selected ? [.button,.selected]:[.button]
        button.isPointerInteractionEnabled=true
        button.addAction(UIAction{[weak self] _ in
            guard let self,self.editor?.revision==self.token else {return}
            perform(self)
        },for:.touchUpInside)
        return button
    }
    private func finish(_ action:(InkLasso)->Void){
        guard let editor,editor.revision==token,editor.dismissDetails(),editor.live else {return}
        action(editor)
    }
    private func item(_ name:String,_ icon:String,red:Bool=false,action:@escaping(InkLasso)->Void){
        add(make(name,icon,red:red){$0.finish(action)})
    }
    private func link(_ title:String,_ symbol:String,to page:Page){
        let b=make(title,symbol){$0.render(page)}
        let chevron=UIImageView(image:UIImage(systemName:"chevron.right",withConfiguration:UIImage.SymbolConfiguration(pointSize:12,weight:.medium)))
        chevron.tintColor=InkChrome.subtle
        chevron.contentMode = .center
        chevron.translatesAutoresizingMaskIntoConstraints=false
        b.addSubview(chevron)
        NSLayoutConstraint.activate([chevron.centerYAnchor.constraint(equalTo:b.centerYAnchor),
                                      chevron.trailingAnchor.constraint(equalTo:b.trailingAnchor,constant:-14)])
        add(b)
    }
    private func render(_ page:Page){
        guard let editor,let fragment=editor.fragment,let board=editor.owner else {return}
        for v in stack.arrangedSubviews {stack.removeArrangedSubview(v);v.removeFromSuperview()}
        height=0
        if page != root {
            add(make(page == .style ? "스타일":"레이어로 이동","chevron.left"){$0.render(.actions)})
            rule()
        }
        let picked=editor.pages.values.flatMap{$0.rows.filter{$0.picked}}
        switch page {
        case .actions:
            item("오려두기","scissors"){$0.copy(cutting:true)}
            item("복사","doc.on.doc"){$0.copy(cutting:false)}
            item("사본 만들기","plus.square.on.square"){$0.duplicate()}
            item("삭제","trash",red:true){$0.edit(.remove)}
            rule()
            item("크기 조정","arrow.up.left.and.arrow.down.right"){$0.showHandles()}
            link("스타일","paintbrush",to:.style)
            item("저장","square.and.arrow.down"){$0.save()}
            rule()
            link("레이어로 이동","square.3.layers.3d",to:.layers)
            let grouped=picked.contains{$0.tag.group>0}
            let combine=editor.pages.values.contains{$0.rows.filter{$0.picked}.count>1} &&
                (!grouped || Set(picked.map{$0.tag.group}).count>1)
            if grouped && combine {item("그룹 해제","rectangle.3.group"){$0.edit(.ungroup)}}
            rule()
            let bar=UIStackView()
            bar.distribution = .fillEqually
            if combine || grouped {
                let b=make(combine ? "그룹화":"그룹 해제","square.on.square.dashed",footer:true){ menu in
                    menu.finish{$0.edit(combine ? .group:.ungroup)}
                }
                bar.addArrangedSubview(b)
            }
            bar.addArrangedSubview(make("맨 앞으로","square.3.layers.3d.top.filled",footer:true){$0.finish{$0.edit(.front)}})
            bar.addArrangedSubview(make("맨 뒤로","square.3.layers.3d.bottom.filled",footer:true){$0.finish{$0.edit(.back)}})
            add(bar,58)
        case .layers:
            for (i,title) in [(1,"앞 레이어"),(0,"기본 레이어"),(-1,"뒤 레이어")] {
                let on=picked.allSatisfy{$0.tag.layer==i}
                add(make(title,on ? "checkmark":"square.3.layers.3d",selected:on){menu in menu.finish{$0.edit(.layer(i))}})
            }
        case .style:
            let strokes=fragment.drawing.strokes
            let markers=strokes.filter{$0.ink.inkType == .marker}
            let a=board.pens.writers.visible,b=board.pens.markers.visible
            let mixed=markers.count==strokes.count ? b+a:a+b
            let swatches=Set(strokes.compactMap{$0.ink.color.inkComponents?.rgb})
            var seen=Set<Int>()
            let colors=mixed.filter{seen.insert($0).inserted}
            for start in stride(from:0,to:colors.count,by:5) {
                let line=UIStackView()
                line.distribution = .fillEqually
                for i in start..<start+5 {
                    guard i<colors.count else {line.addArrangedSubview(UIView());continue}
                    let rgb=colors[i],active=swatches.count==1 && swatches.contains(rgb)
                    let chip=uiButton("",label:InkPalette.name(rgb))
                    let dot=UIView()
                    dot.backgroundColor=UIColor(rgb:rgb)
                    dot.isUserInteractionEnabled=false
                    dot.translatesAutoresizingMaskIntoConstraints=false
                    dot.layer.cornerRadius=13
                    dot.layer.borderWidth=active ? 2:0.5
                    dot.layer.borderColor=UIColor.white.withAlphaComponent(active ? 1:0.32).cgColor
                    chip.addSubview(dot)
                    NSLayoutConstraint.activate([dot.widthAnchor.constraint(equalToConstant:26),dot.heightAnchor.constraint(equalToConstant:26),
                        dot.centerXAnchor.constraint(equalTo:chip.centerXAnchor),dot.centerYAnchor.constraint(equalTo:chip.centerYAnchor)])
                    chip.accessibilityTraits=active ? [.button,.selected]:[.button]
                    chip.isPointerInteractionEnabled=true
                    chip.addAction(UIAction{ [weak self] _ in self?.finish{$0.edit(.tint(rgb))} },for:.touchUpInside)
                    line.addArrangedSubview(chip)
                }
                add(line)
            }
            if !markers.isEmpty {
                rule()
                let label=uiLabel(13,.medium,InkChrome.subtle)
                label.text="   형광펜 농도"
                add(label,27)
                let line=UIStackView()
                line.distribution = .fillEqually
                for percent in [20,32,42,55,70] {
                    let opacity=CGFloat(percent)/100
                    let active=markers.allSatisfy{abs(($0.ink.color.inkComponents?.alpha ?? 0)-opacity)<0.01}
                    let b=uiButton(String(percent)+"%",size:13)
                    InkChrome.style(b,active)
                    b.addAction(UIAction{[weak self] _ in self?.finish{$0.edit(.opacity(opacity))}},for:.touchUpInside)
                    line.addArrangedSubview(b)
                }
                add(line)
            }
        }
        scroller.contentOffset = .zero
        position()
        UIAccessibility.post(notification:.layoutChanged,argument:stack.arrangedSubviews.first)
    }
}
