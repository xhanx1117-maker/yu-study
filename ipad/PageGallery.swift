import UIKit

// Keep thumbnails transient. Only the visible rows ask the PDF queue for a
// small raster and their jobs are cancelled as soon as they leave the shelf.
private final class PagePreview:UITableViewCell {
    let paper=UIImageView()
    let heading=uiLabel(16,.semibold,InkChrome.label)
    let detail=uiLabel(13,.regular,InkChrome.subtle)
    var work:DispatchWorkItem?
    var page=0
    override init(style:UITableViewCell.CellStyle,reuseIdentifier:String?) {
        super.init(style:style,reuseIdentifier:reuseIdentifier)
        paper.contentMode = .scaleAspectFit
        for v in [paper,heading,detail] as [UIView]{contentView.addSubview(v)}
        backgroundColor = .clear
        let selected=UIView()
        selected.backgroundColor=InkChrome.raised
        selectedBackgroundView=selected
        detail.numberOfLines=2
    }
    required init?(coder:NSCoder){fatalError()}
    override func layoutSubviews(){
        super.layoutSubviews()
        paper.frame=CGRect(x:15,y:8,width:72,height:100)
        let w=max(1,contentView.bounds.width-105)
        heading.frame=CGRect(x:101,y:29,width:w,height:25)
        detail.frame=CGRect(x:101,y:54,width:w,height:39)
    }
    override func prepareForReuse(){
        super.prepareForReuse()
        work?.cancel();paper.image=nil;page=0
    }
}
private final class PageGallery:UITableViewController {
    weak var board:BoardController?
    override func viewDidLoad(){
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        tableView.backgroundColor=InkChrome.shell
        tableView.separatorColor=InkChrome.hairline
        tableView.rowHeight=116
        tableView.register(PagePreview.self,forCellReuseIdentifier:"preview")
        tableView.showsVerticalScrollIndicator=true
        tableView.tintColor=InkChrome.accent
        tableView.accessibilityLabel="페이지 목록"
        preferredContentSize=CGSize(width:265,height:min(510,CGFloat(board?.tiles.count ?? 0)*116+2))
    }
    override func viewDidAppear(_ animated:Bool){
        super.viewDidAppear(animated)
        if let b=board,let i=b.tiles.firstIndex(where:{$0.page==b.activePage}){
            tableView.scrollToRow(at:IndexPath(row:i,section:0),at:.middle,animated:false)
        }
    }
    override func tableView(_ tableView:UITableView,numberOfRowsInSection section:Int)->Int {board?.tiles.count ?? 0}
    override func tableView(_ tableView:UITableView,cellForRowAt indexPath:IndexPath)->UITableViewCell {
        let cell=tableView.dequeueReusableCell(withIdentifier:"preview",for:indexPath) as! PagePreview
        guard let b=board,let s=b.paper,b.tiles.indices.contains(indexPath.row) else {return cell}
        let tile=b.tiles[indexPath.row],p=tile.page
        let current=p==b.activePage
        cell.page=p
        cell.accessoryType=current ? .checkmark:.none
        cell.heading.text="\(p)쪽"
        cell.heading.textColor=current ? InkChrome.accent:InkChrome.label
        let nums=Set(tile.anchors.filter{$0.choice>0}.map(\.n)).sorted()
        var line=""
        if let a=nums.first,let z=nums.last {
            line=a==z ? "\(a)번":"\(a)~\(z)번"
            if s.graded && b.showResults {
                line+="\n오답 \(nums.filter{s[$0].wrong}.count)"
            }else if !s.locked {
                line+="\n답안 \(nums.filter{s[$0].choice != 0}.count) / \(nums.count)"
            }
        }
        cell.detail.text=line
        cell.work=b.renderer?.render(page:p,size:tile.size,rect:tile.region,crop:tile.crop,scale:0.20){[weak cell] image in
            if cell?.page==p {cell?.paper.image=image}
        }
        return cell
    }
    override func tableView(_ tableView:UITableView,didEndDisplaying cell:UITableViewCell,forRowAt indexPath:IndexPath){
        (cell as? PagePreview)?.work?.cancel()
    }
    override func tableView(_ tableView:UITableView,didSelectRowAt indexPath:IndexPath){
        guard let b=board,b.tiles.indices.contains(indexPath.row) else {return}
        let p=b.tiles[indexPath.row].page
        dismiss(animated:PaperStyle.speed>0){ [weak b] in b?.scrollToPage(p) }
    }
}
extension BoardController {
    func pageChooser(){
        guard !penActive,!busy,!disconnected,let paper else {return}
        if finishToolDismissal(then:{$0.pageChooser()}) {return}
        guard presentedViewController==nil else {return}
        if paper.topic {togglePanel();return}
        let sheet=PageGallery(style:.plain)
        sheet.board=self
        sheet.modalPresentationStyle = .popover
        if let pop=sheet.popoverPresentationController {
            pop.sourceView=bar.strip.pages
            pop.sourceRect=bar.strip.pages.bounds
            pop.permittedArrowDirections = .left
            pop.backgroundColor=InkChrome.shell
            pop.delegate=self
        }
        sheet.loadViewIfNeeded()
        present(sheet,animated:PaperStyle.speed>0)
    }
}
