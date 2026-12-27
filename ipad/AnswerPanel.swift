import UIKit

private final class AnswerDot:UIButton {
    let disc=UILabel()
    init(_ n:Int) {
        super.init(frame:.zero)
        addSubview(disc)
        disc.layer.cornerRadius=13
        disc.layer.masksToBounds=true
        disc.textAlignment = .center
        disc.font = .monospacedDigitSystemFont(ofSize:13,weight:.medium)
        disc.text=String(n)
        disc.isUserInteractionEnabled=false
        tag=n
    }
    required init?(coder:NSCoder){fatalError()}
    override func layoutSubviews(){super.layoutSubviews();disc.frame=CGRect(x:bounds.midX-13,y:bounds.midY-13,width:26,height:26)}
    override var isHighlighted:Bool { didSet { disc.alpha=isHighlighted ? 0.5:1 } }
    func set(_ value:Pick,_ n:Int,graded:Bool,locked:Bool,hide:Bool=false){
        let selected = !hide && tag==value.choice
        let key=graded && value.wrong && value.keys.contains(tag)
        disc.backgroundColor=key ? Pen.red.color : selected ? (value.blue ? Pen.sky.color:PaperStyle.ink) : .white
        disc.textColor=key || selected ? .white : PaperStyle.dim
        disc.layer.borderWidth=key || selected ? 0:1
        disc.layer.borderColor=UIColor(rgb:0xcfd0d4).cgColor
        isEnabled = !locked
        accessibilityTraits=selected ? [.button,.selected]:[.button]
        accessibilityIdentifier="choice.\(n).\(tag)"
        accessibilityLabel="\(n)번 \(tag)번 선지"+(key ? " 정답":"")
    }
}

private final class AnswerRow:UITableViewCell {
    let jump=uiButton("",nil,label:"문항 이동")
    let flag=uiButton("","triangle",label:"헷갈림 표시")
    let dots=(1...5).map(AnswerDot.init)
    var n=1
    var size=4
    let rule=UIView()
    weak var owner:BoardController?
    var manual: ((Int,Int)->Void)?
    override init(style:UITableViewCell.CellStyle,reuseIdentifier:String?) {
        super.init(style:style,reuseIdentifier:reuseIdentifier)
        backgroundColor = .white
        selectionStyle = .none
        contentView.addSubview(rule)
        contentView.addSubview(jump)
        contentView.addSubview(flag)
        jump.titleLabel?.font = .monospacedDigitSystemFont(ofSize:14,weight:.semibold)
        jump.addAction(UIAction { [weak self] _ in if let self { if self.owner?.paper?.graded==true { self.owner?.openReading(self.n) } else { self.owner?.jump(self.n,fold:true) } } },for:.touchUpInside)
        flag.addAction(UIAction { [weak self] _ in if let self { self.owner?.answer(self.n,0,blue:false) } },for:.touchUpInside)
        for dot in dots {
            contentView.addSubview(dot)
            dot.addAction(UIAction { [weak self,weak dot] _ in
                guard let self,let dot else {return}
                if let manual=self.manual { manual(self.n,dot.tag) }
                else { self.owner?.answer(self.n,dot.tag,blue:false,fromPanel:true) }
            },for:.touchUpInside)
        }
    }
    required init?(coder:NSCoder){fatalError()}
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=contentView.bounds.width,h=contentView.bounds.height
        let edge:CGFloat=44
        let space=(w-edge-(manual==nil ? 42:10))/CGFloat(size)
        jump.frame=CGRect(x:3,y:0,width:edge-3,height:h)
        for (i,b) in dots.enumerated(){ b.frame=CGRect(x:edge+CGFloat(i)*space,y:0,width:space,height:h);b.isHidden=i>=size }
        flag.frame=CGRect(x:w-42,y:0,width:42,height:h)
        rule.frame=CGRect(x:10,y:h-0.5,width:w-20,height:0.5)
    }
    func number(_ n:Int, _ size:Int) {
        self.n=n;self.size=size
        jump.setTitle(String(format:"%02d",n),for:.normal)
        jump.accessibilityLabel="\(n)번으로 이동"
        rule.backgroundColor=n%5==0 ? UIColor(rgb:0xced0d4) : PaperStyle.muted
        setNeedsLayout()
    }
    func bind(_ n:Int,owner:BoardController) {
        guard let info=owner.paper else {return}
        self.owner=owner
        number(n,info.sizes[n-1])
        let mark=info[n]
        let grade=info.graded&&owner.showResults
        let hide=info.graded && !owner.showResults
        let focus=info.topic ? n==info.position+1 : n==owner.activeN
        let wrong=grade&&mark.wrong
        jump.setTitleColor(wrong ? Pen.red.color:PaperStyle.ink,for:.normal)
        jump.titleLabel?.font = .monospacedDigitSystemFont(ofSize:14,weight:focus ? .bold:.medium)
        jump.accessibilityValue=wrong ? (mark.omitted==true ? "미응답":"오답"):(mark.choice>0 && !hide ? "\(mark.choice)번 표시":"")
        flag.symbol(mark.doubt && !hide ? "triangle.fill":"triangle",size:13,weight:.medium)
        flag.tintColor=mark.doubt && !hide ? PaperStyle.gold:UIColor(rgb:0xb3b5ba)
        flag.accessibilityLabel="\(n)번 헷갈림 표시"
        flag.accessibilityValue=mark.doubt ? "선택됨":""
        flag.isEnabled = !info.locked
        for dot in dots {dot.set(mark,n,graded:grade,locked:info.locked,hide:hide)}
        contentView.backgroundColor = focus ? PaperStyle.soft:.white
    }
    func confirm(_ n:Int,size:Int,selected:[Int]){
        number(n,size)
        jump.isEnabled=false;flag.isHidden=true
        for d in dots {d.set(Pick(choice:selected.contains(d.tag) ? d.tag:0),n,graded:false,locked:false)}
    }
}

final class AnswerPanel:UIView, UITableViewDataSource, UITableViewDelegate {
    private let line=UIView()
    private let name=uiLabel(16,.semibold)
    private let progress=uiLabel(13,.medium,PaperStyle.dim)
    private let close=uiButton("","sidebar.right",label:"답안판 접기")
    private let mode=UISegmentedControl(items:["선지 연동","OMR만"])
    private let help=uiLabel(12,.regular,PaperStyle.dim)
    private let list=UITableView(frame:.zero,style:.plain)
    private let missing=uiButton("",nil,label:"미응답으로 이동",size:13)
    private let flag=uiButton("",nil,label:"헷갈린 문항으로 이동",size:13)
    private let note=uiLabel(12,.regular,PaperStyle.dim)
    weak var owner:BoardController?
    private var isReview=false
    private var rows=0
    private var lastN=0
    override init(frame:CGRect){
        super.init(frame:frame)
        backgroundColor = .white
        for v in [line,name,progress,close,mode,help,list,missing,flag,note] as [UIView] {addSubview(v)}
        line.backgroundColor=PaperStyle.line
        name.text="답안판"
        help.numberOfLines=2
        help.lineBreakMode = .byWordWrapping
        note.numberOfLines=2
        note.textAlignment = .center
        list.register(AnswerRow.self,forCellReuseIdentifier:"row")
        list.delegate=self;list.dataSource=self
        list.rowHeight=44
        list.showsVerticalScrollIndicator=true
        list.contentInsetAdjustmentBehavior = .never
        list.separatorStyle = .none
        list.backgroundColor = .white
        list.delaysContentTouches=false
        list.alwaysBounceVertical=false
        missing.backgroundColor=PaperStyle.soft;flag.backgroundColor=PaperStyle.soft
        missing.addAction(UIAction { [weak self] _ in self?.owner?.nextIssue(flag:false) },for:.touchUpInside)
        flag.addAction(UIAction { [weak self] _ in self?.owner?.nextIssue(flag:true) },for:.touchUpInside)
        close.addAction(UIAction { [weak self] _ in self?.owner?.togglePanel() },for:.touchUpInside)
        mode.addTarget(self,action:#selector(switchMode),for:.valueChanged)
    }
    required init?(coder:NSCoder){fatalError()}
    @objc private func switchMode(){owner?.setLink(mode.selectedSegmentIndex==0)}
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=bounds.width,h=bounds.height
        line.frame=CGRect(x:0,y:0,width:0.7,height:h)
        name.frame=CGRect(x:17,y:9,width:91,height:30)
        progress.frame=CGRect(x:100,y:10,width:w-149,height:28)
        close.frame=CGRect(x:w-46,y:1,width:44,height:44)
        mode.frame=CGRect(x:14,y:47,width:w-28,height:33)
        help.frame=CGRect(x:17,y:isReview ? 39:83,width:w-34,height:36)
        let start:CGFloat=isReview ? 81:121
        list.frame=CGRect(x:2,y:start,width:w-2,height:max(20,h-start-61))
        missing.frame=CGRect(x:14,y:h-51,width:(w-36)/2,height:41)
        flag.frame=CGRect(x:w/2+4,y:h-51,width:(w-36)/2,height:41)
        note.frame=CGRect(x:12,y:h-51,width:w-24,height:41)
    }
    func tableView(_ tableView:UITableView,numberOfRowsInSection section:Int)->Int {rows}
    func tableView(_ tableView:UITableView,cellForRowAt indexPath:IndexPath)->UITableViewCell {
        let cell=tableView.dequeueReusableCell(withIdentifier:"row",for:indexPath) as! AnswerRow
        if let owner {cell.bind(indexPath.row+1,owner:owner)}
        return cell
    }
    func refresh(reload:Bool=false,focus:Int?=nil) {
        guard let owner,let s=owner.paper else {return}
        if s.locked != isReview {isReview=s.locked;setNeedsLayout()}
        name.text=s.graded ? "채점 결과":"답안판"
        let grade=s.graded && owner.showResults
        let score=Int((Double(s.count-s.recordedWrong)/Double(s.count)*100).rounded())
        progress.text=grade ? "\(score)점  ·  \(s.count)문항":s.locked ? "기록 보호":"\(s.picked) / \(s.count)"
        let link=owner.pens.automatic
        mode.isHidden=isReview
        mode.selectedSegmentIndex=link ? 0:1
        if isReview {
            help.text=grade ? "빨간색은 틀린 문항의 정답이에요." : s.graded ? "채점 표시를 숨겼어요." : "종이 채점 기록은 유지돼요. 새 회차에서 풀 수 있어요."
            if grade && s.recordedWrong>0 && !s.marks.values.contains(where:{ $0.wrong && !$0.keys.isEmpty }) {
                help.text="이전 회차의 오답은 문항 번호에 표시해요."
            }
        } else if !link { help.text="시험지에는 자유롭게 필기하고 답은 이곳에 표시해요." }
        else if owner.isUnmapped { help.text="위치가 불확실한 선지는 이곳에서 직접 표시해 주세요." }
        else { help.text="검정·하늘색으로 선지 번호를 누르거나 짧게 체크해요." }
        let hidden=s.graded && !owner.showResults
        note.isHidden = !hidden
        note.text="상단 메뉴에서 채점 표시를 켤 수 있어요."
        missing.isHidden=hidden;flag.isHidden=hidden
        let n=s.count-s.picked
        // The grade includes blanks. Only explicit omitted wrong answers
        // belong to this group, never unrecorded choices from a paper round.
        let total=s.locked ? s.recordedWrong:n
        let blanks=grade && total>0 ? s.marks.values.filter{$0.wrong && $0.omitted==true}.count:0
        let mixed=blanks>0 && blanks<total
        let title=mixed ? "오답+미응답":(!s.locked || (blanks>0 && blanks==total) ? "미응답":"오답")
        missing.setTitle("\(title) \(total)",for:.normal)
        missing.isEnabled=s.locked ? grade && s.recordedWrong>0:n>0
        flag.setTitle("△  \(s.flagged)",for:.normal)
        flag.isEnabled=s.flagged>0
        missing.accessibilityLabel=mixed ? "오답과 미응답으로 이동":title+"으로 이동"
        missing.accessibilityValue=mixed ? "오답 \(total-blanks)문항, 미응답 \(blanks)문항, 합계 \(total)문항":"\(total)문항"
        if reload || rows != s.count {
            rows=s.count
            list.reloadData()
        }else{
            for cell in list.visibleCells { (cell as? AnswerRow).map { $0.bind($0.n,owner:owner) } }
        }
        if let focus,focus<=rows && focus>0 && !list.isTracking && !list.isDecelerating && bounds.width>1 {
            let path=IndexPath(row:focus-1,section:0)
            if !list.bounds.insetBy(dx:0,dy:4).contains(list.rectForRow(at:path)) {
                list.scrollToRow(at:path,at:.middle,animated:!reload && PaperStyle.speed>0 && lastN>0)
            }
            lastN=focus
        }
    }
}

// Only questions left undecided by the existing, verified key are editable.
// This form never reuses the candidate's own marks as a provisional key.
final class ManualKeysView:UIViewController, UITableViewDataSource {
    let numbers:[Int],sizes:[Int]
    var keys:[Int:[Int]]=[:]
    var apply:(([String:[Int]])->Void)?
    private let titleView=uiLabel(20,.bold)
    private let help=uiLabel(14,.regular,PaperStyle.dim)
    private let cancel=uiButton("취소")
    private let done=uiButton("확인 후 채점")
    private let table=UITableView()
    init(_ numbers:[Int],sizes:[Int]) {
        self.numbers=numbers;self.sizes=sizes
        super.init(nibName:nil,bundle:nil)
        modalPresentationStyle = .formSheet
        preferredContentSize=CGSize(width:455,height:CGFloat(min(710,206+numbers.count*48)))
    }
    required init?(coder:NSCoder){fatalError()}
    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .light
        view.backgroundColor = .white
        for v in [titleView,help,cancel,done,table] as [UIView]{view.addSubview(v)}
        help.text="확정 정답을 찾지 못한 문항이에요. 정답표와 대조한 번호만 선택해 주세요. 복수 정답은 모두 표시하고 이번 회차에만 적용해요."
        help.numberOfLines=0
        table.rowHeight=48
        table.dataSource=self
        table.separatorStyle = .none
        table.register(AnswerRow.self,forCellReuseIdentifier:"row")
        cancel.addAction(UIAction { [weak self] _ in self?.dismiss(animated:true) },for:.touchUpInside)
        done.addAction(UIAction { [weak self] _ in
            guard let self,self.keys.count==self.numbers.count else {return}
            let values=Dictionary(uniqueKeysWithValues:self.keys.map { (String($0.key),$0.value) })
            let submit=self.apply
            self.dismiss(animated:true){submit?(values)}
        },for:.touchUpInside)
        update()
    }
    override func viewDidLayoutSubviews(){
        super.viewDidLayoutSubviews()
        let b=view.safeAreaLayoutGuide.layoutFrame,w=b.width,t=b.minY
        titleView.frame=CGRect(x:24,y:t+20,width:w-48,height:30)
        help.frame=CGRect(x:24,y:t+54,width:w-48,height:72)
        table.frame=CGRect(x:16,y:t+136,width:w-32,height:max(15,b.height-207))
        cancel.frame=CGRect(x:18,y:b.maxY-59,width:68,height:44)
        done.frame=CGRect(x:w-147,y:b.maxY-59,width:128,height:44)
    }
    private func update(){
        titleView.text="정답 확인  \(keys.count) / \(numbers.count)"
        done.isEnabled=keys.count==numbers.count
        done.primary(done.isEnabled)
    }
    func tableView(_ tableView:UITableView,numberOfRowsInSection section:Int)->Int {numbers.count}
    func tableView(_ tableView:UITableView,cellForRowAt indexPath:IndexPath)->UITableViewCell {
        let cell=tableView.dequeueReusableCell(withIdentifier:"row",for:indexPath) as! AnswerRow
        let n=numbers[indexPath.row]
        cell.manual={ [weak self,weak cell] n,k in
            guard let self else { return }
            var set=Set(self.keys[n] ?? [])
            if !set.insert(k).inserted {set.remove(k)}
            self.keys[n]=set.isEmpty ? nil:set.sorted()
            cell?.confirm(n,size:self.sizes[n-1],selected:Array(set))
            self.update()
        }
        cell.confirm(n,size:sizes[n-1],selected:keys[n] ?? [])
        return cell
    }
}
