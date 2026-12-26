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
            if item == .more {
                b.setPreferredSymbolConfiguration(UIImage.SymbolConfiguration(pointSize:13,weight:.semibold),forImageIn:.normal)
            }
            b.addAction(UIAction{ [weak editor] _ in
                guard let editor,editor.revision==token else {return}
                switch item {
                case .cut:editor.copy(cutting:true)
                case .copy:editor.copy(cutting:false)
                case .duplicate:editor.duplicate()
                case .delete:editor.edit(.remove)
                case .resize:editor.showHandles()
                case .paste:editor.paste()
                case .more,.style:editor.showDetails(style:item == .style)
                }
            },for:.touchUpInside)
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
