import UIKit
import PencilKit

// Keep the short strip near the selection. On a narrow split view, less
// frequent actions move to the chevron instead of shrinking their targets.
final class LassoStrip:UIView {
    private let plate=UIVisualEffectView(effect:UIBlurEffect(style:.systemChromeMaterialDark))
    private var tools=[(UIButton,CGFloat)]()
    private var rules=[UIView]()
    private enum Item:String {
        case cut="오려두기",copy="복사",duplicate="사본 만들기",delete="삭제"
        case resize="크기 조정",style="스타일",more="선택 더 보기",paste="붙여넣기"
        var width:CGFloat {
            switch self {
            case .cut:return 76
            case .copy,.delete:return 55
            case .duplicate:return 94
            case .resize:return 81
            case .style:return 66
            case .more:return 44
            case .paste:return 102
            }
        }
    }
    override init(frame:CGRect) {
        super.init(frame:frame)
        overrideUserInterfaceStyle = .dark
        layer.shadowColor=UIColor.black.cgColor
        layer.shadowRadius=11
        layer.shadowOffset=CGSize(width:0,height:4)
        layer.shadowOpacity=0.20
        plate.layer.cornerRadius=22
        plate.layer.cornerCurve = .continuous
        plate.clipsToBounds=true
        addSubview(plate)
    }
    required init?(coder:NSCoder){fatalError()}
    private func clearTools(){
        for (b,_) in tools {b.removeFromSuperview()}
        for v in rules {v.removeFromSuperview()}
        tools.removeAll();rules.removeAll()
    }
    func configure(_ editor:InkLasso,pasting:Bool){
        clearTools()
        let token=editor.revision
        let items:[Item]=pasting ? [.paste]:[.cut,.copy,.duplicate,.delete,.resize,.style,.more]
        for item in items {
            let b=uiButton(item == .more ? "":item.rawValue,item == .more ? "chevron.right":nil,label:item.rawValue)
            b.accessibilityIdentifier="lasso."+String(describing:item)
            b.setTitleColor(item == .delete ? UIColor(rgb:0xff827c):InkChrome.label,for:.normal)
            b.titleLabel?.font = .systemFont(ofSize:14,weight:.medium)
            b.tintColor=InkChrome.label
            b.isPointerInteractionEnabled=true
            if item == .more || item == .style {
                b.showsMenuAsPrimaryAction=true
                b.menu=item == .more ? editor.detailMenu():editor.styleMenu()
                if item == .more {
                    b.setPreferredSymbolConfiguration(UIImage.SymbolConfiguration(pointSize:13,weight:.semibold),forImageIn:.normal)
                    b.addAction(UIAction{ [weak editor] _ in
                        guard let editor,editor.revision==token else {return}
                        editor.showHandles()
                    },for:.menuActionTriggered)
                }
            }else {
                b.addAction(UIAction{ [weak editor] _ in
                    guard let editor,editor.revision==token else {return}
                    switch item {
                    case .cut:editor.copy(cutting:true)
                    case .copy:editor.copy(cutting:false)
                    case .duplicate:editor.duplicate()
                    case .delete:editor.edit(.remove)
                    case .resize:editor.showHandles()
                    case .paste:editor.paste()
                    default:break
                    }
                },for:.touchUpInside)
            }
            let divider=UIView()
            divider.backgroundColor=UIColor.white.withAlphaComponent(0.24)
            divider.isUserInteractionEnabled=false
            tools.append((b,item.width))
            rules.append(divider)
            plate.contentView.addSubview(divider)
            plate.contentView.addSubview(b)
        }
    }
    func place(over selection:CGRect,in room:CGRect) {
        let available=max(1,room.width-14)
        var width=tools.reduce(CGFloat.zero){$0+$1.1}
        for (button,_) in tools {button.isHidden=false}
        if tools.count>1 {
            // Delete stays one tap away, including in narrow Stage Manager windows.
            for i in [5,4,2,0,1] where width>available {
                width-=tools[i].1
                tools[i].0.isHidden=true
            }
        }
        width=min(available,width)
        let x=max(7,min(room.width-width-7,selection.midX-width/2))
        let above=selection.minY-56,below=selection.maxY+12
        let y=above>=6 ? above:below+50<=room.height ? below:6
        frame=CGRect(x:floor(x),y:floor(max(0,min(y,room.height-46))),width:width,height:44)
        plate.frame=bounds
        var left:CGFloat=0
        for (i,pair) in tools.enumerated() {
            let (b,w)=pair
            rules[i].isHidden=b.isHidden || left==0
            guard !b.isHidden else {continue}
            rules[i].frame=CGRect(x:left,y:13,width:0.5,height:18)
            b.frame=CGRect(x:left,y:0,width:w,height:44)
            left+=w
        }
    }
}

extension InkLasso {
    private func action(_ title:String,_ symbol:String,delete:Bool=false,selected:Bool=false,
                        _ callback:@escaping (InkLasso)->Void)->UIAction {
        let tag=revision
        return UIAction(title:title,image:UIImage(systemName:symbol),attributes:delete ? .destructive:[],
                        state:selected ? .on:.off){ [weak self] _ in
            guard let self,self.revision==tag else {return}
            callback(self)
        }
    }
    func styleMenu()->UIMenu {
        guard let owner,let fragment else {return UIMenu(children:[])}
        let selected=fragment.drawing.strokes
        let anyMarker=selected.contains{$0.ink.inkType == .marker}
        let primary=anyMarker && selected.allSatisfy{$0.ink.inkType == .marker}
        let banks=primary ? owner.pens.markers.visible+owner.pens.writers.visible:owner.pens.writers.visible+owner.pens.markers.visible
        let swatches=Set(selected.compactMap{$0.ink.color.inkComponents?.rgb})
        var seen=Set<Int>()
        var entries=[UIMenuElement]()
        for rgb in banks where seen.insert(rgb).inserted {
            let a=action(InkPalette.name(rgb),"circle.fill",selected:swatches.count==1 && swatches.contains(rgb)){$0.edit(.tint(rgb))}
            a.image=UIImage(systemName:"circle.fill")?.withTintColor(UIColor(rgb:rgb),renderingMode:.alwaysOriginal)
            entries.append(a)
        }
        if anyMarker {
            let levels:[CGFloat]=[0.20,0.32,0.42,0.55,0.70]
            let options=levels.map { value in
                action(String(Int((value*100).rounded()))+"%","circle.lefthalf.filled"){$0.edit(.opacity(value))}
            }
            entries.append(UIMenu(title:"형광펜 농도",image:UIImage(systemName:"drop.halffull"),children:options))
        }
        return UIMenu(title:"스타일",image:UIImage(systemName:"paintbrush"),children:entries)
    }
    func detailMenu()->UIMenu {
        let picked=pages.values.flatMap{$0.rows.filter{$0.picked}}
        let grouped=picked.contains{$0.tag.group != 0}
        let standard:[UIMenuElement]=[
            action("오려두기","scissors"){$0.copy(cutting:true)},
            action("복사","doc.on.doc"){$0.copy(cutting:false)},
            action("사본 만들기","plus.square.on.square"){$0.duplicate()},
            action("삭제","trash",delete:true){$0.edit(.remove)}
        ]
        let layers=[(1,"앞 레이어"),(0,"기본 레이어"),(-1,"뒤 레이어")].map{ value,title in
            action(title,"square.3.layers.3d",selected:picked.allSatisfy{$0.tag.layer==value}){$0.edit(.layer(value))}
        }
        var order=[UIMenuElement]()
        if grouped {order.append(action("그룹 해제","rectangle.3.group"){$0.edit(.ungroup)})}
        if pages.values.contains(where:{$0.rows.filter{$0.picked}.count>1}) &&
           (!grouped || Set(picked.map{$0.tag.group}).count>1) {
            order.append(action("그룹화","square.on.square.dashed"){$0.edit(.group)})
        }
        order.append(action("맨 앞으로","square.3.layers.3d.top.filled"){$0.edit(.front)})
        order.append(action("맨 뒤로","square.3.layers.3d.bottom.filled"){$0.edit(.back)})
        return UIMenu(children:[
            UIMenu(title:"",options:.displayInline,children:standard),
            UIMenu(title:"",options:.displayInline,children:[
                action("크기 조정","arrow.up.left.and.arrow.down.right"){$0.showHandles()},
                styleMenu(),action("저장","square.and.arrow.down"){$0.save()}
            ]),
            UIMenu(title:"레이어로 이동",image:UIImage(systemName:"square.3.layers.3d"),children:layers),
            UIMenu(title:"",options:.displayInline,children:order)
        ])
    }
}
