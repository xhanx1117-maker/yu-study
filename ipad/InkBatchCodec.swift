import UIKit
import PencilKit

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
            return try storagePage(state,page:page,size:size,remaining:remaining)
        } catch InkSaveFailure.limit {
            throw StudyError("용량이 커서 이번 편집을 적용하지 않았어요. 선택 범위를 줄여 주세요.")
        } catch let failure as InkSaveFailure {
            let step=reverse ? "복원":"편집"
            throw StudyError("\(page)쪽 \(step) 전 \(failure.rawValue) 확인에 실패해 이번 편집을 적용하지 않았어요.")
        }
    }

    static func storagePage(_ state:InkStack,page:Int,size:CGSize,remaining:Int=48*1024*1024) throws ->InkPage {
        let strokes=state.drawing.strokes
        guard strokes.count<=30000,state.tags.allSatisfy({i,tag in
            strokes.indices.contains(i) && (0...Int(Int32.max)).contains(tag.group) && (-1...1).contains(tag.layer)
        }) else {
            throw InkSaveFailure.layers
        }
        if strokes.isEmpty {
            return InkPage(page:page,strokes:[],pencilKit:"")
        }
        guard size.width.isFinite,size.height.isFinite,size.width>0,size.height>0,
              strokes.allSatisfy({!$0.path.isEmpty}) else {throw InkSaveFailure.path}

        try Task.checkCancellation()
        // Do not round-trip the geometry before projection. Rebuilding the
        // native archive from the stroke list also drops deleted revisions.
        let snapshot=PKDrawing(strokes:strokes)
        let data=snapshot.dataRepresentation()
        guard !data.isEmpty else {throw InkSaveFailure.archive}
        guard data.count<=remaining/4*3 else {throw InkSaveFailure.limit}
        try Task.checkCancellation()
        guard let restored=try? PKDrawing(data:data),restored.strokes.count==strokes.count else {
            throw InkSaveFailure.restore
        }
        // A valid portable neighbour must never conceal a lost native mask.
        for (input,output) in zip(strokes,restored.strokes) {
            guard !output.path.isEmpty,input.ink.inkType==output.ink.inkType,
                  input.mask==nil || output.mask != nil else {throw InkSaveFailure.restore}
        }
        try Task.checkCancellation()
        let lines=lines(state.drawing,size:size)
        guard !lines.isEmpty else {throw InkSaveFailure.projection}
        guard lines.count<=30000 else {throw InkSaveFailure.limit}
        let pk=data.base64EncodedString()
        guard !pk.isEmpty else {throw InkSaveFailure.archive}
        return InkPage(page:page,strokes:lines,pencilKit:pk,inkStack:state.rows)
    }

    // Export only. A support file can retain a native page even if no
    // portable segment exists. It is never submitted as a normal ink write.
    static func recoveryPage(_ state:InkStack,page:Int,size:CGSize) throws ->InkPage {
        let drawing=state.drawing
        guard !drawing.strokes.isEmpty else {
            return InkPage(page:page,strokes:[],pencilKit:"",projection:2)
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
        return InkPage(page:page,strokes:lines(drawing,size:size),
                       pencilKit:data.base64EncodedString(),projection:2,inkStack:state.rows)
    }
}
