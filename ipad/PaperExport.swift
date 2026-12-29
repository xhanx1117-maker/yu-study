import UIKit
import PencilKit

enum PaperSymbol {
    case pencil(GradePencil)
    case number(CGPoint,CGFloat,Int,UIColor)
    case stroke([CGPoint],CGFloat,UIColor)
    func draw() {
        switch self {
        case let .pencil(stamp):
            stamp.pigment.draw(in:stamp.rect,blendMode:.multiply,alpha:1)
        case let .number(p,r,n,color):
            color.setFill()
            UIBezierPath(ovalIn:CGRect(x:p.x-r,y:p.y-r,width:r*2,height:r*2)).fill()
            let font=UIFont.monospacedDigitSystemFont(ofSize:r*1.31,weight:.semibold)
            let attrs:[NSAttributedString.Key:Any]=[.font:font,.foregroundColor:UIColor.white]
            let text=String(n) as NSString
            let size=text.size(withAttributes:attrs)
            text.draw(at:CGPoint(x:p.x-size.width/2,y:p.y-size.height/2),withAttributes:attrs)
        case let .stroke(points,width,color):
            guard let first=points.first else {return}
            let path=UIBezierPath()
            path.move(to:first)
            for p in points.dropFirst(){path.addLine(to:p)}
            path.lineWidth=width
            path.lineJoinStyle = .round
            path.lineCapStyle = .round
            color.setStroke()
            path.stroke()
        }
    }
}

struct WrittenPage {
    let number:Int
    let size:CGSize
    let region: CGRect
    let crop: CGRect
    let ink: PKDrawing?
    let symbols: [PaperSymbol]
    // Called from the main actor to take a snapshot. The renderer below
    // owns a separate CGPDFDocument and does not mutate any live canvas.
    @MainActor init(_ tile:PaperTile,_ paper:Paper,show:Bool,ink:PKDrawing?) {
        number=tile.page
        size=tile.size
        region=tile.region
        crop=tile.crop
        symbols=tile.symbols(paper,show:show)
        self.ink=ink
    }
    private func drawPage(_ ctx:CGContext, source:CGPDFPage) {
        SheetProjection.paint(source,in:ctx,size:size,rect:region,crop:crop)
    }
    private var scale:CGFloat { min(3,sqrt(9_000_000/max(1,region.width*region.height)),7500/max(region.width,region.height)) }
    private func paint(_ ctx:CGContext,source:CGPDFPage) {
        let rect=CGRect(origin:.zero,size:region.size)
        ctx.setFillColor(UIColor.white.cgColor)
        ctx.fill(rect)
        if region==CGRect(origin:.zero,size:size) && crop==region {
            drawPage(ctx,source:source)
        } else {
            // Do not retain hidden text or the other questions behind
            // a cropped topic. Only the visible area travels with the file.
            let options=UIGraphicsImageRendererFormat()
            options.opaque=true
            options.scale=scale
            options.preferredRange = .standard
            let patch=UIGraphicsImageRenderer(size:region.size,format:options).image { out in
                out.cgContext.setFillColor(UIColor.white.cgColor)
                out.cgContext.fill(rect)
                drawPage(out.cgContext,source:source)
            }
            patch.draw(in:rect)
        }
        if let ink,!ink.strokes.isEmpty {
            // Retain searchable PDF text and protect its black strokes,
            // including on cropped topic sheets and overlapping markers.
            ink.image(from:region,scale:scale).draw(in:rect,blendMode:.multiply,alpha:1)
        }
        for element in symbols {element.draw()}
    }
    static func write(_ pages:[WrittenPage],from data:Data,to url:URL) throws {
        let error=StudyError("원본 PDF를 확인할 수 없어요.")
        guard let provider=CGDataProvider(data:data as CFData),let pdf=CGPDFDocument(provider),!pages.isEmpty else {throw error}
        guard pdf.allowsPrinting else {throw StudyError("이 PDF의 인쇄 권한을 확인해 주세요.")}
        let format=UIGraphicsPDFRendererFormat()
        format.documentInfo=[kCGPDFContextCreator as String:"Yu: study"]
        let renderer=UIGraphicsPDFRenderer(bounds:CGRect(origin:.zero,size:pages[0].region.size),format:format)
        var failed=false
        try renderer.writePDF(to:url){ ctx in
            for page in pages {
                guard let original=pdf.page(at:page.number),!Task.isCancelled else {failed=true;break}
                autoreleasepool{
                    guard let projection=SheetProjection(original) else {failed=true;return}
                    let factor=projection.paperWidth/page.size.width
                    let size=CGSize(width:page.region.width*factor,height:page.region.height*factor)
                    ctx.beginPage(withBounds:CGRect(origin:.zero,size:size),pageInfo:[:])
                    let c=ctx.cgContext
                    c.saveGState()
                    c.scaleBy(x:factor,y:factor)
                    UITraitCollection(userInterfaceStyle:.light).performAsCurrent {
                        page.paint(c,source:original)
                    }
                    c.restoreGState()
                }
            }
        }
        guard !failed,let verify=CGPDFDocument(url as CFURL),verify.numberOfPages==pages.count else {throw error}
        try FileManager.default.setAttributes([.protectionKey:FileProtectionType.complete],ofItemAtPath:url.path)
    }
}

extension BoardController:UIDocumentPickerDelegate {
    func makePDF() async throws -> URL {
        guard let s=paper,let data=renderer?.source,!penActive else {throw StudyError("필기를 마친 뒤 다시 시도해 주세요.")}
        // install marks duplicate rows and failed restores as display-only.
        // A v3 row has no portable strokes to fall back to. A later real erase
        // leaves an empty drawing, which is still a valid snapshot.
        let outputPages=Set(tiles.map(\.page))
        if let blocked=s.pages.first(where:{row in
            row.inkBrush?.v==3 && outputPages.contains(row.page) &&
                (protectedInkPages.contains(row.page) || drawings[row.page]==nil)
        }) {
            throw StudyError("\(blocked.page)쪽 필기를 확인할 수 없어 PDF를 만들지 못했어요. 시험지를 다시 열어 필기를 확인해 주세요.")
        }
        for t in tiles where t.live {t.capture()}
        let pages=tiles.map{WrittenPage($0,s,show:showResults,ink:drawings[$0.page])}
        let title=s.topic ? s.title+" "+String(s.position+1)+"번":s.title
        let invalid=CharacterSet.controlCharacters.union(CharacterSet(charactersIn:"/:\\"))
        let clean=title.components(separatedBy:invalid).joined()
        let name=String(clean.unicodeScalars.prefix(41))
        let url=try OutgoingFile.destination("필기 · "+name+".pdf")
        do {
            try await Task.detached(priority:.userInitiated){try WrittenPage.write(pages,from:data,to:url)}.value
            return url
        } catch {
            try? FileManager.default.removeItem(at:url.deletingLastPathComponent())
            throw error
        }
    }
    func exportPDF(){
        guard !busy,!penActive,printingURL==nil else {return}
        setBusy(true,"필기 PDF 만드는 중")
        acting=Task { [weak self] in
            guard let self else {return}
            do {
                let url=try await self.makePDF()
                if Task.isCancelled || self.view.window==nil {
                    try? FileManager.default.removeItem(at:url.deletingLastPathComponent())
                    return
                }
                self.setBusy(false)
                self.printingURL=url
                let picker=UIDocumentPickerViewController(forExporting:[url],asCopy:true)
                picker.delegate=self
                self.present(picker,animated:true)
            }catch{
                self.setBusy(false)
                self.notify(self.reason(error))
            }
        }
    }
    func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]){
        finishExport()
        if !urls.isEmpty {notify("필기 PDF를 저장했어요.")}
    }
    func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController){finishExport()}
    private func finishExport(){
        if let url=printingURL {
            try? FileManager.default.removeItem(at:url.deletingLastPathComponent())
            printingURL=nil
        }
    }
}
