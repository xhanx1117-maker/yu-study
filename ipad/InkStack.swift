import UIKit
import PencilKit

// Metadata is sparse and follows the native strokes, never the PDF, answers
// or the flattened vector segments. A partial erasure may produce several
// portable segments for one PencilKit stroke.
struct InkTag:Equatable {
    var group=0
    var layer=0
    // Local width of a legacy pen without trustworthy native type metadata.
    var legacyWidth:CGFloat?=nil
}
struct InkStack:Equatable {
    var drawing:PKDrawing
    var tags:[Int:InkTag]

    init(_ drawing:PKDrawing=PKDrawing(),rows:[[Int]]?=nil) {
        self.drawing=drawing
        tags=[:]
        if let rows {
            for r in rows where r.count==3 && drawing.strokes.indices.contains(r[0]) &&
                  (0...Int(Int32.max)).contains(r[1]) && (-1...1).contains(r[2]) {
                tags[r[0]]=InkTag(group:r[1],layer:r[2])
            }
        }
    }
    // A page that has never been written to has no stored drawing. A new
    // empty PKDrawing may carry a different revision every time we read it.
    // Blank-to-blank updates must not consume an undo or a save.
    static func == (lhs:Self,rhs:Self)->Bool {
        guard lhs.tags==rhs.tags else {return false}
        return lhs.drawing==rhs.drawing || (lhs.drawing.strokes.isEmpty && rhs.drawing.strokes.isEmpty)
    }
    var rows:[[Int]]? {
        let values=tags.keys.sorted().compactMap { i -> [Int]? in
            guard let tag=tags[i],tag.group != 0 || tag.layer != 0 else {return nil}
            return [i,tag.group,tag.layer]
        }
        return values.isEmpty ? nil:values
    }
    var nextGroup:Int {
        let used=Set(tags.values.map(\.group))
        var candidate=1
        while used.contains(candidate) {candidate+=1}
        return candidate
    }
    struct Entry {
        var stroke:PKStroke
        var tag=InkTag()
        var placement:InkWindow?
        var picked:Bool {placement != nil}
    }
    func entries() -> [Entry] {
        drawing.strokes.enumerated().map { i,s in Entry(stroke:s,tag:tags[i] ?? InkTag()) }
    }
    // Preserve layer order even after using the marker-only eraser. Swift's
    // stable sort keeps the order *within* each layer unchanged.
    static func assembled(_ values:[Entry])->InkStack {
        // The last selected stroke was removed. Carry no historical drawing or tags.
        guard !values.isEmpty else {return InkStack()}
        let ordered=values.sorted{ $0.tag.layer<$1.tag.layer }
        var info=[Int:InkTag]()
        for (i,row) in ordered.enumerated() {
            if row.tag != InkTag() {info[i]=row.tag}
        }
        var result=InkStack(PKDrawing(strokes:ordered.map(\.stroke)))
        result.tags=info
        return result
    }
    // Follow existing paths when PencilKit inserts or erases strokes. Do
    // not associate an old group with a new stroke at the same array index.
    private struct PathKey:Hashable {
        let date:Date
        let seed:UInt32
        let count:Int
        init(_ s:PKStroke){date=s.path.creationDate;seed=s.randomSeed;count=s.path.count}
    }
    func replacing(_ replacement:PKDrawing)->InkStack {
        guard !tags.isEmpty,!replacement.strokes.isEmpty else {return InkStack(replacement)}
        var byPath=[PathKey:InkTag]()
        for (i,tag) in tags where drawing.strokes.indices.contains(i) {
            byPath[PathKey(drawing.strokes[i])]=tag
        }
        return Self.assembled(replacement.strokes.map {
            Entry(stroke:$0,tag:byPath[PathKey($0)] ?? InkTag())
        })
    }
}

struct InkChange {
    let page:Int
    let before,after:InkStack
}
