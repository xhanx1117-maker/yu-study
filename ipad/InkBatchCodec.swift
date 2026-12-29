import UIKit
import PencilKit

#if SIM_CHECK
// Installed only by one synchronous, synthetic codec call. The normal SIM
// board, detached saves and device builds never supply an observation.
final class MaskObservation:Encodable {
    private static let key="study.sim.mask.case"
    static var current:MaskObservation? {Thread.current.threadDictionary[key] as? MaskObservation}
    let name:String
    var at="input",result="started",fault:String?
    var source:[[Int]]?,bound:[[Int]]?,parts:[Int]?,tags:Int?
    var index:Int?,comparison:String?,drift:Double?
    var checks=[String]()
    init(_ name:String) {self.name=name}

    func run<T>(_ body:() throws ->T) throws ->T {
        let local=Thread.current.threadDictionary
        guard local[Self.key]==nil else {throw StudyError("nested mask observation")}
        local[Self.key]=self
        defer {local.removeObject(forKey:Self.key)}
        return try body()
    }

    // Per stroke: tool, path count, fill (-1 absent, 0 winding, 1 even-odd),
    // contours, curve commands. Never retain coordinates, ids or PK data.
    static func shapes(_ strokes:[PKStroke])->[[Int]] {
        strokes.map { s in
            var contours=0,curves=0
            s.mask?.cgPath.applyWithBlock { item in
                switch item.pointee.type {
                case .moveToPoint:contours+=1
                case .addCurveToPoint,.addQuadCurveToPoint:curves+=1
                default:break
                }
            }
            let fill=s.mask.map{$0.usesEvenOddFillRule ? 1:0} ?? -1
            return [InkBrush.code(s) ?? 0,s.path.count,fill,contours,curves]
        }
    }
}
#endif

// Only the failure stage leaves the worker. Do not log ink, page contents,
// document identifiers, paths or the archive.
enum InkSaveFailure:String,Error {
    case layers="획과 레이어",path="필기 경로",archive="필기 원본",restore="원본 복원"
    case projection="표시 선분",limit="저장 용량"
    func message(page:Int)->StudyError {
        StudyError("\(page)쪽 필기를 변환하지 못해 저장을 멈췄어요. (\(rawValue) 확인 필요)")
    }
}

extension InkCodec {
    // Encode the visible stroke list, not the mutable edit history of a canvas.
    // An empty page is an explicit member of the transaction in either direction.
    static func batchPage(_ state:InkStack,page:Int,size:CGSize,reverse:Bool,remaining:Int) throws ->InkPage {
        do {
            return try storagePage(state,page:page,size:size,remaining:remaining,reverse:reverse)
        } catch InkSaveFailure.limit {
            throw StudyError("용량이 커서 이번 편집을 적용하지 않았어요. 선택 범위를 줄여 주세요.")
        } catch let failure as InkSaveFailure {
            let step=reverse ? "복원":"편집"
            throw StudyError("\(page)쪽 \(step) 전 \(failure.rawValue) 확인에 실패해 이번 편집을 적용하지 않았어요.")
        }
    }

    static func storagePage(_ state:InkStack,page:Int,size:CGSize,remaining:Int=48*1024*1024,
                            reverse:Bool?=nil) throws ->InkPage {
        let strokes=state.drawing.strokes
        #if SIM_CHECK
        let observation=MaskObservation.current
        observation?.source=MaskObservation.shapes(strokes)
        observation?.tags=state.tags.count
        observation?.at="layers"
        #endif
        guard strokes.count<=30000,state.tags.allSatisfy({i,tag in
            strokes.indices.contains(i) && (0...Int(Int32.max)).contains(tag.group) && (-1...1).contains(tag.layer)
        }) else {
            throw InkSaveFailure.layers
        }
        if strokes.isEmpty {
            #if SIM_CHECK
            observation?.at="clear"
            observation?.parts=[]
            #endif
            return InkPage(page:page,strokes:[],pencilKit:"")
        }
        #if SIM_CHECK
        observation?.at="path"
        #endif
        guard size.width.isFinite,size.height.isFinite,size.width>0,size.height>0,
              strokes.allSatisfy({!$0.path.isEmpty}) else {throw InkSaveFailure.path}

        try Task.checkCancellation()
        let (lines,parts)=project(state,size:size)
        #if SIM_CHECK
        observation?.at="project"
        observation?.parts=parts
        #endif
        guard !lines.isEmpty else {throw InkSaveFailure.projection}
        guard lines.count<=30000 else {throw InkSaveFailure.limit}
        try Task.checkCancellation()
        let (data,brush,mask)=try InkArchive.encode(state,parts:parts,size:size,remaining:remaining,reverse:reverse)
        #if SIM_CHECK
        observation?.at="payload"
        #endif
        try Task.checkCancellation()
        let pk=data.base64EncodedString()
        guard !pk.isEmpty else {throw InkSaveFailure.archive}
        guard (brush.v==2)==(mask != nil) else {throw InkSaveFailure.restore}
        let result=InkPage(page:page,strokes:lines,pencilKit:pk,inkStack:state.rows,inkBrush:brush,
                           inkMask:mask?.base64EncodedString())
        if mask != nil {
            try confirmEnvelope(result,state,size,parts)
            try Task.checkCancellation()
        }
        return result
    }

    private static func confirmEnvelope(_ page:InkPage,_ state:InkStack,_ size:CGSize,_ parts:[Int]) throws {
        do {
            // Use the same base64, manifest, PK reader, tag restoration and
            // projection checks as a newly installed paper before sending.
            let again=try openPage(page,size:size)
            try InkArchive.verify(state.drawing.strokes,again.drawing.strokes)
            guard again.rows==state.rows,page.inkBrush?.rows.map({$0[2]})==parts
                else {throw InkArchive.Fault.count}
            #if SIM_CHECK
            try PartialEraseChecks.checkSupportBoundary()
            PartialEraseChecks.envelopeStep("open")
            #endif
        } catch is InkArchive.Fault {throw InkSaveFailure.restore}
    }

    // Never turn a display fallback into a new archive. Keep the exact
    // ordered source rows (including duplicates) and any unmounted pages.
    static func recoveryPages(_ source:[InkPage],keeping protected:Set<Int>,
                              snapshots:[(Int,InkStack,CGSize)]) throws ->[InkPage] {
        try Task.checkCancellation()
        guard protected.isSubset(of:Set(source.map(\.page))) else {throw InkSaveFailure.restore}
        let residues=Dictionary(grouping:source.filter{$0.inkBrush?.v==3},by:\.page)
        var current=[Int:InkPage]()
        for (page,state,size) in snapshots where !protected.contains(page) {
            guard current[page]==nil else {throw InkSaveFailure.restore}
            current[page]=try autoreleasepool {
                if let original=residues[page]?.first {
                    let prior=try openPage(original,size:size)
                    if try InkResidue.unchanged(state,prior) {return original}
                }
                return try recoveryPage(state,page:page,size:size)
            }
        }
        var used=Set<Int>()
        var rows=try source.map { original -> InkPage in
            guard let latest=current[original.page] else {return original}
            guard used.insert(original.page).inserted else {throw InkSaveFailure.restore}
            return latest
        }
        for page in current.keys.sorted() where !used.contains(page) {
            if let latest=current[page] {rows.append(latest)}
        }
        try Task.checkCancellation()
        return rows
    }

    // Export only. A support file can retain a native page even if no
    // portable segment exists. It is never submitted as a normal ink write.
    static func recoveryPage(_ state:InkStack,page:Int,size:CGSize) throws ->InkPage {
        try Task.checkCancellation()
        let drawing=state.drawing
        guard !drawing.strokes.isEmpty else {
            return InkPage(page:page,strokes:[],pencilKit:"",projection:2)
        }
        let (lines,parts)=project(state,size:size)
        if lines.isEmpty {
            // An edited residue needs its exact attachment too. Unverified
            // export bytes below must not impersonate any checked manifest.
            do {return try verifiedPage(state,page:page,size:size)}
            catch InkSaveFailure.restore {}
            catch InkSaveFailure.projection {}
        }
        func verified(_ value:PKDrawing)->Data? {
            let data=value.dataRepresentation()
            guard !data.isEmpty,let restored=try? PKDrawing(data:data),
                  restored.strokes.count==drawing.strokes.count else {return nil}
            return data
        }
        guard let data=verified(drawing) ?? verified(PKDrawing(strokes:drawing.strokes)) else {
            throw InkSaveFailure.restore
        }
        try Task.checkCancellation()
        if lines.isEmpty {
            return InkPage(page:page,strokes:[],pencilKit:data.base64EncodedString(),
                           projection:2,inkStack:state.rows)
        }
        // A support file still keeps undecidable native bytes. Never claim a
        // verified binding or a successful normal save for those bytes.
        let binding:(InkBrush,InkStack)?
        do {binding=try InkBrush.bind(state,parts:parts,bytes:data)}
        catch is InkArchive.Fault {binding=nil}
        var brush:InkBrush?
        if let (candidate,read)=binding {
            do {
                try InkArchive.verify(drawing.strokes,read.drawing.strokes)
                brush=candidate
            } catch InkArchive.Fault.mask {
                do {
                    #if SIM_CHECK
                    PartialEraseChecks.observeSupportSource(data)
                    #endif
                    let (encoded,bound,mask)=try InkArchive.encode(state,parts:parts,size:size,
                                                              remaining:48*1024*1024,reverse:nil)
                    let result=InkPage(page:page,strokes:lines,pencilKit:encoded.base64EncodedString(),
                                       projection:2,inkStack:state.rows,inkBrush:bound,
                                       inkMask:mask?.base64EncodedString())
                    try confirmEnvelope(result,state,size,parts)
                    try Task.checkCancellation()
                    return result
                } catch InkSaveFailure.restore {
                    // Only the optional boundary repair failed. Preserve the
                    // original count-checked bytes for support, never the
                    // rejected envelope or its manifest. No normal ACK.
                    brush=nil
                }
            } catch is InkArchive.Fault {
                // Retain the existing support-only raw payload without a
                // verified manifest for unrelated, undecidable legacy ink.
                brush=nil
            }
        }
        try Task.checkCancellation()
        return InkPage(page:page,strokes:lines,pencilKit:data.base64EncodedString(),
                       projection:2,inkStack:state.rows,inkBrush:brush)
    }
}
